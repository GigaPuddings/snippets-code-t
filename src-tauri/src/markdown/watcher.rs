use log::{debug, error, info, warn};
use notify::event::{ModifyKind, RenameMode};
use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

use crate::attachment::{
    cleanup_attachments_for_deleted_files, sync_attachments_for_renamed_files_in_workspace,
};

// ── 发往前端的事件负载 ────────────────────────────────────────────────────────

#[derive(serde::Serialize, Clone)]
struct FilesBatchPayload {
    created: Vec<String>,
    modified: Vec<String>,
    deleted: Vec<String>,
    renamed: Vec<RenameEntry>,
}

#[derive(serde::Serialize, Clone)]
struct DirChangedPayload {
    created: Vec<String>,
    deleted: Vec<String>,
    renamed: Vec<RenameEntry>,
}

#[derive(serde::Serialize, Clone)]
struct RenameEntry {
    from: String,
    to: String,
}

// ── 内部待处理事件类型 ────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq)]
enum PendingKind {
    Create,
    Modify,
    Remove,
    RenameFrom,
    DirCreate,
    DirRemove,
}

// ── Remove 候选（等待配对的 Create，用于检测 rename）────────────────────────

struct RemoveCandidate {
    time: Instant,
    /// 在 Remove 事件到达时 path 可能还存在（is_dir() 仍为 true），需提前记录
    was_dir: bool,
}

enum WatcherMessage {
    Event(Event),
    Stop,
}

struct ProcessorControl {
    stopped: Arc<AtomicBool>,
    sender: Sender<WatcherMessage>,
}

impl Drop for ProcessorControl {
    fn drop(&mut self) {
        self.stopped.store(true, Ordering::Release);
        // 唤醒空闲接收；停止标志也会丢弃已经排队的事件和待发批次。
        let _ = self.sender.send(WatcherMessage::Stop);
        // 不在 Drop 中 join：替换监听器可能持有应用状态锁，也可能发生在 UI 线程。
    }
}

// ── FileWatcher ───────────────────────────────────────────────────────────────

pub struct FileWatcher {
    // 字段按声明顺序释放，先停止处理线程，再释放 notify 的事件发送端。
    _processor: ProcessorControl,
    _watcher: RecommendedWatcher,
    ignore_list: Arc<Mutex<HashSet<PathBuf>>>,
}

impl FileWatcher {
    /// 启动文件监听。
    /// 使用 AppHandle 而非 WebviewWindow，使监听器生命周期与应用一致，
    /// 不受 config 窗口关闭/重新打开影响。
    pub fn start(workspace_root: PathBuf, app_handle: AppHandle) -> Result<Self, String> {
        if !Self::is_current_workspace(&app_handle, &workspace_root) {
            return Err("工作区已切换，跳过过期文件监听器".to_string());
        }
        let ignore_list = Arc::new(Mutex::new(HashSet::<PathBuf>::new()));
        let ignore_clone = Arc::clone(&ignore_list);
        let root_clone = workspace_root.clone();

        let (tx, rx) = channel();
        let processor = ProcessorControl {
            stopped: Arc::new(AtomicBool::new(false)),
            sender: tx.clone(),
        };

        let event_handler = move |res: Result<Event, notify::Error>| match res {
            Ok(event) => {
                let _ = tx.send(WatcherMessage::Event(event));
            }
            Err(e) => error!("文件监听错误: {:?}", e),
        };

        let mut watcher = RecommendedWatcher::new(event_handler, Config::default())
            .map_err(|e| format!("创建文件监听器失败: {}", e))?;

        watcher
            .watch(&workspace_root, RecursiveMode::Recursive)
            .map_err(|e| format!("启动文件监听失败: {}", e))?;

        info!(
            "✅ [FileWatcher] 文件监听器已启动，监听目录: {}",
            workspace_root.display()
        );

        Self::start_debounce_processor(
            rx,
            root_clone,
            ignore_clone,
            app_handle,
            Arc::clone(&processor.stopped),
        )?;

        Ok(Self {
            _processor: processor,
            _watcher: watcher,
            ignore_list,
        })
    }

    pub fn ignore_next_change(&self, path: PathBuf) {
        if let Ok(mut list) = self.ignore_list.lock() {
            list.insert(path);
        }
    }

    // ── 防抖处理任务 ──────────────────────────────────────────────────────────

    fn start_debounce_processor(
        rx: Receiver<WatcherMessage>,
        workspace_root: PathBuf,
        ignore_list: Arc<Mutex<HashSet<PathBuf>>>,
        app_handle: AppHandle,
        stopped: Arc<AtomicBool>,
    ) -> Result<(), String> {
        std::thread::Builder::new()
            .name("markdown-file-watcher".to_string())
            .spawn(move || {
                Self::process_events(rx, &workspace_root, &stopped, |batch| {
                    Self::handle_batch(batch, &workspace_root, &ignore_list, &app_handle, &stopped);
                });
                debug!("[FileWatcher] 处理线程已退出: {}", workspace_root.display());
            })
            .map_err(|e| format!("启动文件监听处理线程失败: {}", e))?;
        Ok(())
    }

    fn process_events(
        rx: Receiver<WatcherMessage>,
        workspace_root: &Path,
        stopped: &AtomicBool,
        mut handle_batch: impl FnMut(Vec<(PathBuf, PendingKind)>),
    ) {
        let debounce = Duration::from_millis(500);
        let mut pending: HashMap<PathBuf, (PendingKind, Instant)> = HashMap::new();
        let mut remove_candidates: HashMap<PathBuf, RemoveCandidate> = HashMap::new();
        let mut last_event_time = Instant::now();
        let mut total_events_received: usize = 0;
        let mut total_batches_sent: usize = 0;

        while !stopped.load(Ordering::Acquire) {
            match rx.recv_timeout(Duration::from_millis(100)) {
                Ok(WatcherMessage::Stop) | Err(RecvTimeoutError::Disconnected) => break,
                Ok(WatcherMessage::Event(event)) => {
                    if stopped.load(Ordering::Acquire) {
                        break;
                    }
                    if Self::should_ignore(&event, workspace_root) {
                        continue;
                    }
                    last_event_time = Instant::now();
                    let event_file_count = event.paths.len();
                    total_events_received += event_file_count;
                    Self::merge_event(event, &mut pending, &mut remove_candidates, last_event_time);
                }
                Err(RecvTimeoutError::Timeout) => {
                    if stopped.load(Ordering::Acquire) {
                        break;
                    }
                    if pending.is_empty() && remove_candidates.is_empty() {
                        continue;
                    }

                    let now = Instant::now();
                    if now.duration_since(last_event_time) < debounce {
                        continue;
                    }

                    // 孤立的 Remove 候选 → 升级为真正的删除事件
                    let stale: Vec<PathBuf> = remove_candidates
                        .iter()
                        .filter(|(_, c)| now.duration_since(c.time) >= debounce)
                        .map(|(p, _)| p.clone())
                        .collect();
                    for p in stale {
                        let c = remove_candidates.remove(&p).unwrap();
                        let kind = if c.was_dir {
                            PendingKind::DirRemove
                        } else {
                            PendingKind::Remove
                        };
                        pending.entry(p).or_insert((kind, now));
                    }

                    let batch: Vec<(PathBuf, PendingKind)> =
                        pending.drain().map(|(p, (k, _))| (p, k)).collect();

                    if !batch.is_empty() {
                        total_batches_sent += 1;
                        let merged = total_events_received - batch.len();
                        debug!(
                                "🔄 [FileWatcher] 批量处理 {} 个变更事件（累计收到 {} 个，合并 {} 个，已发送 {} 批）",
                                batch.len(),
                                total_events_received,
                                merged,
                                total_batches_sent
                            );
                        handle_batch(batch);
                    }
                }
            }
        }
    }

    // ── 事件合并 ──────────────────────────────────────────────────────────────

    fn merge_event(
        event: Event,
        pending: &mut HashMap<PathBuf, (PendingKind, Instant)>,
        remove_candidates: &mut HashMap<PathBuf, RemoveCandidate>,
        now: Instant,
    ) {
        for (position, path) in event.paths.into_iter().enumerate() {
            let is_dir = path.is_dir();
            if matches!(
                event.kind,
                EventKind::Modify(ModifyKind::Name(RenameMode::From | RenameMode::Both))
            ) && position == 0
                && path
                    .extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
            {
                pending.insert(path, (PendingKind::RenameFrom, now));
                continue;
            }

            let kind = match event.kind {
                EventKind::Modify(ModifyKind::Name(RenameMode::From)) => {
                    EventKind::Remove(notify::event::RemoveKind::Any)
                }
                EventKind::Modify(ModifyKind::Name(RenameMode::To)) => {
                    EventKind::Create(notify::event::CreateKind::Any)
                }
                EventKind::Modify(ModifyKind::Name(RenameMode::Both)) if position == 0 => {
                    EventKind::Remove(notify::event::RemoveKind::Any)
                }
                EventKind::Modify(ModifyKind::Name(RenameMode::Both)) => {
                    EventKind::Create(notify::event::CreateKind::Any)
                }
                kind => kind,
            };
            let new_kind = match kind {
                EventKind::Create(_) => {
                    if is_dir {
                        // 检查同父目录是否有配对的目录 Remove 候选 → rename
                        let parent = path.parent();
                        let old_dir: Option<PathBuf> = remove_candidates
                            .iter()
                            .find(|(p, c)| c.was_dir && p.parent() == parent)
                            .map(|(p, _)| p.clone());
                        if let Some(old) = old_dir {
                            let c = remove_candidates.remove(&old).unwrap();
                            // 保留旧目录的 DirRemove，让 handle_batch 配对
                            pending.insert(old, (PendingKind::DirRemove, c.time));
                        }
                        PendingKind::DirCreate
                    } else {
                        // 检查同父目录 + 同扩展名的文件 Remove 候选 → rename
                        let parent = path.parent();
                        let ext = path.extension().and_then(|s| s.to_str());
                        let old_file: Option<PathBuf> = remove_candidates
                            .iter()
                            .find(|(p, c)| {
                                !c.was_dir
                                    && p.parent() == parent
                                    && p.extension().and_then(|s| s.to_str()) == ext
                            })
                            .map(|(p, _)| p.clone());
                        if let Some(old) = old_file {
                            let c = remove_candidates.remove(&old).unwrap();
                            pending.insert(old, (PendingKind::Remove, c.time));
                        }
                        PendingKind::Create
                    }
                }
                EventKind::Remove(_) => {
                    // path 在 Remove 事件到达时可能已不存在，is_dir() 返回 false
                    // 用"路径不存在且无扩展名"作为已删除目录的启发式判断
                    let was_dir = is_dir || (!path.exists() && path.extension().is_none());
                    remove_candidates.insert(path.clone(), RemoveCandidate { time: now, was_dir });
                    continue;
                }
                EventKind::Modify(_) => {
                    if is_dir {
                        continue;
                    }
                    PendingKind::Modify
                }
                _ => continue,
            };

            // 合并规则
            let entry = pending.entry(path).or_insert((new_kind.clone(), now));
            match (&entry.0, &new_kind) {
                // Remove 后跟 Create/Modify → git pull 替换场景，视为 Modify
                (PendingKind::Remove, PendingKind::Create)
                | (PendingKind::Remove, PendingKind::Modify) => {
                    *entry = (PendingKind::Modify, now);
                }
                // 已是 Remove → 保持
                (PendingKind::Remove, _) => {}
                // 新事件是 Remove → 覆盖
                (_, PendingKind::Remove) => {
                    *entry = (PendingKind::Remove, now);
                }
                // Create 后跟 Modify → 保持 Create
                (PendingKind::Create, PendingKind::Modify) => {}
                _ => {
                    *entry = (new_kind, now);
                }
            }
        }
    }

    // ── 批量处理 ──────────────────────────────────────────────────────────────

    fn handle_batch(
        events: Vec<(PathBuf, PendingKind)>,
        workspace_root: &Path,
        ignore_list: &Arc<Mutex<HashSet<PathBuf>>>,
        app_handle: &AppHandle,
        stopped: &Arc<AtomicBool>,
    ) {
        if stopped.load(Ordering::Acquire)
            || !Self::is_current_workspace(app_handle, workspace_root)
        {
            return;
        }
        let mut md_created: Vec<(PathBuf, String)> = Vec::new();
        let mut md_modified: Vec<(PathBuf, String)> = Vec::new();
        let mut md_deleted: Vec<(PathBuf, String)> = Vec::new();
        let mut dir_created: Vec<String> = Vec::new();
        let mut dir_deleted: Vec<String> = Vec::new();

        for (path, kind) in &events {
            match kind {
                PendingKind::DirCreate => {
                    if let Some(rel) = Self::rel(workspace_root, path) {
                        debug!("📂 [FileWatcher] 目录创建: {}", rel);
                        dir_created.push(rel);
                    }
                }
                PendingKind::DirRemove => {
                    if let Some(rel) = Self::rel(workspace_root, path) {
                        debug!("🗑️ [FileWatcher] 目录删除: {}", rel);
                        dir_deleted.push(rel);
                    }
                }
                _ => {
                    // 只处理 .md 文件
                    if path.extension().and_then(|s| s.to_str()) != Some("md") {
                        continue;
                    }
                    if !path.starts_with(workspace_root) {
                        continue;
                    }

                    // 应用内部修改 → 忽略
                    let should_process = ignore_list
                        .lock()
                        .map(|mut l| !l.remove(path))
                        .unwrap_or(true);
                    if !should_process {
                        debug!("⏭️ [FileWatcher] 忽略应用内部修改: {}", path.display());
                        continue;
                    }

                    let rel = match Self::rel(workspace_root, path) {
                        Some(r) => r,
                        None => continue,
                    };

                    match kind {
                        PendingKind::Create => {
                            debug!("📄 [FileWatcher] 文件创建: {}", rel);
                            md_created.push((path.clone(), rel));
                        }
                        PendingKind::Modify => {
                            debug!("✏️ [FileWatcher] 文件修改: {}", rel);
                            md_modified.push((path.clone(), rel));
                        }
                        PendingKind::Remove | PendingKind::RenameFrom => {
                            if path.exists() {
                                debug!("✏️ [FileWatcher] 文件仍存在，视为修改: {}", rel);
                                md_modified.push((path.clone(), rel));
                            } else {
                                debug!("🗑️ [FileWatcher] 文件删除: {}", rel);
                                md_deleted.push((path.clone(), rel));
                            }
                        }
                        _ => {}
                    }
                }
            }
        }

        // ── 文件 Rename 检测 ──────────────────────────────────────────────────
        // 同批次、同目录中出现配对的 Create + Remove → 视为 rename（启发式）
        let mut renames: Vec<RenameEntry> = Vec::new();
        let mut del_used: HashSet<usize> = HashSet::new();
        let mut cre_used: HashSet<usize> = HashSet::new();

        if (!md_deleted.is_empty() || !dir_deleted.is_empty())
            && (!md_created.is_empty() || !dir_created.is_empty())
        {
            // A nearby create/delete pair can be unrelated. Only stable document IDs
            // may authorize rewriting other files in response to watcher events.
            if let Ok(_guard) = super::commands::WORKSPACE_FILES_LOCK.write() {
                if stopped.load(Ordering::Acquire)
                    || !Self::is_current_workspace(app_handle, workspace_root)
                {
                    return;
                }
                let caches = app_handle.state::<Arc<RwLock<super::CacheManager>>>();
                let moved = caches
                    .read()
                    .ok()
                    .map(|cache| {
                        Self::confirmed_document_moves(
                            workspace_root,
                            &cache,
                            &md_deleted,
                            &dir_deleted,
                            &md_created,
                            &dir_created,
                        )
                    })
                    .unwrap_or_default();
                if !moved.is_empty() {
                    let changes: Vec<_> = moved
                        .iter()
                        .map(|(from, to)| super::link_updates::Relocation {
                            from,
                            to,
                            old_title: None,
                        })
                        .collect();
                    super::commands::sync_document_links(
                        app_handle,
                        &super::file_system_manager::FileSystemManager::new(
                            workspace_root.to_owned(),
                        ),
                        &changes,
                    );
                    for (from, to) in moved {
                        if let (Some(di), Some(ci)) = (
                            md_deleted.iter().position(|(path, _)| path == &from),
                            md_created.iter().position(|(path, _)| path == &to),
                        ) {
                            del_used.insert(di);
                            cre_used.insert(ci);
                            renames.push(RenameEntry {
                                from: md_deleted[di].1.clone(),
                                to: md_created[ci].1.clone(),
                            });
                        }
                    }
                }
            }
        }

        for (di, (dp, dr)) in md_deleted.iter().enumerate() {
            if del_used.contains(&di) {
                continue;
            }
            for (ci, (_, cr)) in md_created.iter().enumerate() {
                if cre_used.contains(&ci) {
                    continue;
                }
                // 同目录视为 rename 候选，由前端根据 frontmatter id 进一步确认
                if dp.parent() == md_created[ci].0.parent() {
                    renames.push(RenameEntry {
                        from: dr.clone(),
                        to: cr.clone(),
                    });
                    del_used.insert(di);
                    cre_used.insert(ci);
                    break;
                }
            }
        }

        let final_md_created: Vec<String> = md_created
            .iter()
            .enumerate()
            .filter(|(i, _)| !cre_used.contains(i))
            .map(|(_, (_, r))| r.clone())
            .collect();
        let final_md_deleted: Vec<String> = md_deleted
            .iter()
            .enumerate()
            .filter(|(i, _)| !del_used.contains(i))
            .map(|(_, (_, r))| r.clone())
            .collect();

        // ── 目录 Rename 检测（需在 cache 更新前完成，以区分真实删除与重命名）────
        let mut dir_renames: Vec<RenameEntry> = Vec::new();
        let mut dd_used: HashSet<usize> = HashSet::new();
        let mut dc_used: HashSet<usize> = HashSet::new();

        for (di, del) in dir_deleted.iter().enumerate() {
            for (ci, cre) in dir_created.iter().enumerate() {
                if dc_used.contains(&ci) {
                    continue;
                }
                let dp = Path::new(del)
                    .parent()
                    .map(|p| p.to_string_lossy().to_string());
                let cp = Path::new(cre)
                    .parent()
                    .map(|p| p.to_string_lossy().to_string());
                if dp == cp {
                    dir_renames.push(RenameEntry {
                        from: del.clone(),
                        to: cre.clone(),
                    });
                    dd_used.insert(di);
                    dc_used.insert(ci);
                    break;
                }
            }
        }

        let final_dir_deleted: Vec<String> = dir_deleted
            .iter()
            .enumerate()
            .filter(|(i, _)| !dd_used.contains(i))
            .map(|(_, s)| s.clone())
            .collect();
        let final_dir_created: Vec<String> = dir_created
            .iter()
            .enumerate()
            .filter(|(i, _)| !dc_used.contains(i))
            .map(|(_, s)| s.clone())
            .collect();

        // ── 更新 CacheManager ─────────────────────────────────────────────────
        if let Some(cs) = app_handle.try_state::<Arc<RwLock<crate::markdown::CacheManager>>>() {
            if let Ok(mut cache) = cs.write() {
                // 工作区切换会先停止旧 watcher 再替换 cache；等待锁期间可能已失效。
                // 持锁期间不读取其他应用状态，避免与切换路径发生锁顺序反转。
                if stopped.load(Ordering::Acquire) {
                    return;
                }
                let mut dirty = false;

                for (path, rel) in md_created
                    .iter()
                    .filter(|(_, r)| final_md_created.contains(r))
                {
                    dirty |= cache.add_file(path, workspace_root).is_ok();
                    let _ = rel;
                }
                for (path, _) in &md_modified {
                    dirty |= cache.update_file(path, workspace_root).is_ok();
                }
                for (path, rel) in md_deleted
                    .iter()
                    .filter(|(_, r)| final_md_deleted.contains(r))
                {
                    dirty |= cache.remove_file(path, workspace_root).is_ok();
                    let _ = rel;
                }
                for re in &renames {
                    let old = workspace_root.join(&re.from);
                    let new = workspace_root.join(&re.to);
                    // 重命名不能只删除旧项；否则新文件会从 cache.json 丢失，
                    // 后续保存和按时间排序都会读取不到它。
                    let removed = cache.remove_file(&old, workspace_root).is_ok();
                    let added = cache.add_file(&new, workspace_root).is_ok();
                    dirty |= removed || added;
                }
                // 删除目录时，清理该目录下所有文件的 cache 元数据及分类元数据
                for dir_rel in &final_dir_deleted {
                    let removed = cache.remove_directory_files(dir_rel);
                    if removed > 0 {
                        dirty = true;
                    }
                    info!(
                        "🗑️ [FileWatcher] 目录删除，清理 cache 文件元数据 {} 条: {}",
                        removed, dir_rel
                    );
                }

                if dirty {
                    if let Err(e) = cache.save() {
                        error!("保存 cache 失败: {}", e);
                    } else {
                        debug!("💾 [FileWatcher] 批量保存 cache 完成");
                    }
                }
            }
        }

        if stopped.load(Ordering::Acquire)
            || !Self::is_current_workspace(app_handle, workspace_root)
        {
            return;
        }

        // ── 发送事件到 config 窗口 ────────────────────────────────────────────
        // Git 同步、文件列表、编辑器均在 config 窗口，无需广播到其他窗口。
        let win = app_handle.get_webview_window("config");

        // 文件变更
        let has_file_events = !final_md_created.is_empty()
            || !md_modified.is_empty()
            || !final_md_deleted.is_empty()
            || !renames.is_empty();

        if has_file_events {
            // ── 同步附件 ───────────────────────────────────────────────────────
            // 文件删除时清理附件
            if !final_md_deleted.is_empty() {
                // A rename out of this directory can arrive without its destination.
                // It does not authorize deleting attachments that still belong to the note.
                let renamed_from: HashSet<&PathBuf> = events
                    .iter()
                    .filter_map(|(path, kind)| (*kind == PendingKind::RenameFrom).then_some(path))
                    .collect();
                let deleted_abs_paths: Vec<String> = final_md_deleted
                    .iter()
                    .map(|r| workspace_root.join(r))
                    .filter(|path| !renamed_from.contains(path))
                    .filter(|path| !crate::markdown::trash::was_soft_deleted(path))
                    .map(|path| path.to_string_lossy().to_string())
                    .collect();
                let app_handle_clone = app_handle.clone();
                let root = workspace_root.to_path_buf();
                let stopped = Arc::clone(stopped);
                tauri::async_runtime::spawn(async move {
                    if stopped.load(Ordering::Acquire)
                        || !Self::is_current_workspace(&app_handle_clone, &root)
                    {
                        return;
                    }
                    if let Err(e) =
                        cleanup_attachments_for_deleted_files(&app_handle_clone, &deleted_abs_paths)
                            .await
                    {
                        warn!("清理删除文件的附件失败: {}", e);
                    }
                });
            }

            // 文件重命名时同步附件
            if !renames.is_empty() {
                let renamed_abs: Vec<(String, String)> = renames
                    .iter()
                    .map(|r| {
                        (
                            workspace_root.join(&r.from).to_string_lossy().to_string(),
                            workspace_root.join(&r.to).to_string_lossy().to_string(),
                        )
                    })
                    .collect();
                let root = workspace_root.to_path_buf();
                // 配置也从原工作区读取，不能从可能已被替换的全局 WorkspaceManager 获取。
                match crate::markdown::workspace::read_workspace(&root.join(".snippets-code")) {
                    Ok(workspace) => {
                        let config = workspace.settings.attachment;
                        let stopped = Arc::clone(stopped);
                        tauri::async_runtime::spawn_blocking(move || {
                            if stopped.load(Ordering::Acquire) {
                                return;
                            }
                            if let Err(e) = sync_attachments_for_renamed_files_in_workspace(
                                &root,
                                &config,
                                &renamed_abs,
                            ) {
                                warn!("同步重命名文件的附件失败: {}", e);
                            }
                        });
                    }
                    Err(e) => warn!("读取原工作区附件配置失败，跳过附件重命名: {}", e),
                }
            }

            let payload = FilesBatchPayload {
                created: final_md_created,
                modified: md_modified.iter().map(|(_, r)| r.clone()).collect(),
                deleted: final_md_deleted,
                renamed: renames,
            };

            // 只有当有实际变化时才发送事件
            let has_changes = !payload.created.is_empty()
                || !payload.modified.is_empty()
                || !payload.deleted.is_empty()
                || !payload.renamed.is_empty();

            if has_changes {
                if let Some(w) = &win {
                    if let Err(e) = w.emit("files-changed-batch", &payload) {
                        warn!("发送 files-changed-batch 失败: {}", e);
                    }
                }

                // 通知 Git 状态可能已变化（工作区有文件变更）
                if let Some(w) = &win {
                    if let Err(e) = w.emit("git-workspace-changed", ()) {
                        warn!("发送 git-workspace-changed 失败: {}", e);
                    }
                }
            }
        }

        // 目录变更
        if !dir_created.is_empty() || !dir_deleted.is_empty() {
            let payload = DirChangedPayload {
                created: final_dir_created,
                deleted: final_dir_deleted,
                renamed: dir_renames,
            };
            if let Some(w) = &win {
                if let Err(e) = w.emit("dirs-changed-batch", &payload) {
                    warn!("发送 dirs-changed-batch 失败: {}", e);
                }

                // 通知 Git 状态可能已变化（目录有变更）
                if let Err(e) = w.emit("git-workspace-changed", ()) {
                    warn!("发送 git-workspace-changed 失败: {}", e);
                }
            }
        }
    }

    // ── 辅助 ──────────────────────────────────────────────────────────────────

    fn confirmed_document_moves(
        root: &Path,
        cache: &super::CacheManager,
        deleted: &[(PathBuf, String)],
        removed_dirs: &[String],
        created: &[(PathBuf, String)],
        new_dirs: &[String],
    ) -> Vec<(PathBuf, PathBuf)> {
        let mut candidates: HashSet<_> = created.iter().map(|(path, _)| path.clone()).collect();
        for dir in new_dirs {
            candidates.extend(
                walkdir::WalkDir::new(root.join(dir))
                    .into_iter()
                    .filter_entry(|entry| {
                        !entry.file_name().to_string_lossy().starts_with('.')
                            && entry.file_name() != "assets"
                    })
                    .filter_map(Result::ok)
                    .filter(|entry| entry.file_type().is_file())
                    .map(|entry| entry.into_path()),
            );
        }
        let mut destinations: HashMap<String, Vec<PathBuf>> = HashMap::new();
        for path in candidates {
            if !path
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
                || path.is_symlink()
            {
                continue;
            }
            let Ok(file) = std::fs::File::open(&path) else {
                continue;
            };
            if let Ok(Some(metadata)) =
                super::metadata::read_front_matter_metadata(std::io::BufReader::new(file))
            {
                destinations.entry(metadata.id).or_default().push(path);
            }
        }
        let mut previous: HashMap<&str, Vec<&str>> = HashMap::new();
        for (relative, metadata) in cache.get_all_files() {
            if destinations.contains_key(&metadata.id) {
                previous.entry(&metadata.id).or_default().push(relative);
            }
        }
        let mut moves = Vec::new();
        for (id, targets) in &destinations {
            if let (Some([relative]), [to]) = (
                previous.get(id.as_str()).map(Vec::as_slice),
                targets.as_slice(),
            ) {
                let from = root.join(relative);
                if from != *to
                    && !from.exists()
                    && (deleted.iter().any(|(path, _)| path == &from)
                        || removed_dirs
                            .iter()
                            .any(|dir| Path::new(relative).starts_with(dir)))
                {
                    moves.push((from, to.clone()));
                }
            }
        }
        moves
    }

    fn is_current_workspace(app_handle: &AppHandle, workspace_root: &Path) -> bool {
        crate::json_config::get_workspace_root(app_handle)
            .ok()
            .flatten()
            .is_some_and(|current| current == workspace_root)
    }

    fn rel(workspace_root: &Path, path: &Path) -> Option<String> {
        path.strip_prefix(workspace_root)
            .ok()
            .map(|r| r.to_string_lossy().replace('\\', "/"))
    }

    fn should_ignore(event: &Event, workspace_root: &Path) -> bool {
        // 忽略 .snippets-code 配置目录
        for path in &event.paths {
            if let Ok(relative) = path.strip_prefix(workspace_root) {
                if relative.starts_with(".snippets-code") {
                    return true;
                }
            }
        }
        // 必须涉及 .md 文件或目录
        // 注意：Remove 事件到达时路径可能已不存在，is_dir() 会返回 false
        // 用"路径不存在且无扩展名"作为已删除目录的启发式判断
        let relevant = event.paths.iter().any(|p| {
            p.is_dir()
                || p.extension().and_then(|s| s.to_str()) == Some("md")
                || (!p.exists() && p.extension().is_none())
        });
        !relevant
    }
}

#[cfg(test)]
mod link_move_tests {
    use super::*;
    use std::fs;

    #[test]
    fn external_markdown_move_requires_one_matching_document_id() {
        let root =
            std::env::temp_dir().join(format!("markdown-watcher-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(root.join("new")).unwrap();
        let mut cache =
            crate::markdown::CacheManager::new_silent(root.join(".snippets-code")).unwrap();
        let old = root.join("Old.md");
        let new = root.join("new/Other.md");
        let header = "---\nid: stable-id\ntitle: Display title\ncreated: today\nmodified: today\ntype: note\n---\n";
        fs::write(&old, header).unwrap();
        cache.add_file(&old, &root).unwrap();
        fs::rename(&old, &new).unwrap();
        let check = || {
            FileWatcher::confirmed_document_moves(
                &root,
                &cache,
                &[(old.clone(), "Old.md".into())],
                &[],
                &[],
                &["new".into()],
            )
        };
        assert_eq!(check(), vec![(old.clone(), new.clone())]);
        fs::write(root.join("new/Copy.md"), header).unwrap();
        assert!(check().is_empty());
        fs::write(&new, header.replace("stable-id", "different-id")).unwrap();
        fs::write(root.join("new/Copy.md"), "unrelated").unwrap();
        assert!(check().is_empty());
        fs::remove_dir_all(root).unwrap();
    }
}
