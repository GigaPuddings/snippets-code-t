use crate::db;
use crate::db::DesktopFileCacheRecord;
use crate::icon::{extract_app_icon, CachedIcon};
use crate::search::{fuzzy_search, SearchResult};
use dirs::desktop_dir;
use log::warn;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::SystemTime;
use tauri::AppHandle;
use walkdir::WalkDir;

#[derive(Debug, Clone)]
struct DesktopFileInfo {
    id: String,
    title: String,
    content: String,
    icon: Option<String>,
    source_mtime: Option<u64>,
    size: Option<u64>,
    created: Option<String>,
    modified: Option<String>,
    last_indexed_at: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopFilePreview {
    pub preview_type: String,
    pub file_path: String,
    pub file_name: String,
    pub extension: String,
    pub text_content: Option<String>,
    pub image_url: Option<String>,
    pub size: u64,
    pub created: Option<String>,
    pub modified: Option<String>,
    pub truncated: bool,
    pub message: Option<String>,
}

static DESKTOP_FILES_CACHE: LazyLock<Mutex<Option<Vec<DesktopFileInfo>>>> =
    LazyLock::new(|| Mutex::new(None));
static DESKTOP_INDEX_WRITE: Mutex<()> = Mutex::new(());
static DESKTOP_FILES_INITIALIZED: AtomicBool = AtomicBool::new(false);
static DESKTOP_ICON_REBUILD_GENERATION: AtomicU64 = AtomicU64::new(0);

pub fn invalidate_desktop_files_cache() {
    DESKTOP_FILES_INITIALIZED.store(false, Ordering::Release);
    invalidate_desktop_files_memory_cache();
}

pub fn cancel_desktop_file_icon_rebuild() {
    DESKTOP_ICON_REBUILD_GENERATION.fetch_add(1, Ordering::AcqRel);
    crate::window::clear_scan_progress_for("desktop-files");
}

fn desktop_icon_rebuild_active(generation: u64) -> bool {
    DESKTOP_ICON_REBUILD_GENERATION.load(Ordering::Acquire) == generation
        && crate::APP
            .get()
            .map(|app| crate::app_config::is_plugin_enabled(app, "desktop-files"))
            .unwrap_or(false)
}

pub fn invalidate_desktop_files_memory_cache() {
    if let Ok(mut cache) = DESKTOP_FILES_CACHE.lock() {
        *cache = None;
    }
}

fn desktop_file_icon_cache_key(path: &str) -> String {
    format!("desktop-file-icon:{}", path)
}

fn get_file_modified_timestamp(path: &Path) -> Option<u64> {
    path.metadata()
        .ok()
        .and_then(|meta| meta.modified().ok())
        .and_then(|modified| modified.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs())
}

fn load_cached_desktop_file_icon(path: &Path) -> Option<String> {
    let path_str = path.to_string_lossy().to_string();
    let current_mtime = get_file_modified_timestamp(path);
    let Ok(Some(icon)) = db::get_icon_from_cache(&desktop_file_icon_cache_key(&path_str)) else {
        return None;
    };

    if icon.source_mtime == current_mtime {
        Some(icon.data)
    } else {
        None
    }
}

fn persist_desktop_file_icon(path: &Path, icon: &str) {
    let path_str = path.to_string_lossy().to_string();
    let cached_icon = CachedIcon {
        data: icon.to_string(),
        timestamp: SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs(),
        source_mtime: get_file_modified_timestamp(path),
    };

    let _ = db::insert_icon_to_cache(&desktop_file_icon_cache_key(&path_str), &cached_icon);
}

fn resolve_desktop_file_icon(path: &Path) -> Option<String> {
    if !crate::icon::is_icon_cache_enabled() {
        return get_file_icon(path);
    }

    if let Some(icon) = load_cached_desktop_file_icon(path) {
        return Some(icon);
    }

    let path_str = path.to_string_lossy().to_string();
    let icon = extract_app_icon(&path_str).or_else(|| get_file_icon(path));
    if let Some(ref icon_data) = icon {
        persist_desktop_file_icon(path, icon_data);
    }

    icon
}

fn cleanup_missing_desktop_file_icons(current_paths: &[String]) {
    let Ok(cache) = db::load_all_icon_cache() else {
        return;
    };
    let current_paths = current_paths
        .iter()
        .map(String::as_str)
        .collect::<HashSet<_>>();

    for key in cache
        .keys()
        .filter(|key| key.starts_with("desktop-file-icon:"))
    {
        let path = key.trim_start_matches("desktop-file-icon:");
        if !current_paths.contains(path) {
            let _ = db::delete_icon_from_cache(key);
            crate::icon::remove_icon_cache_for_path(path);
        }
    }
}

fn is_supported_desktop_file(path: &Path) -> bool {
    const SUPPORTED_EXTENSIONS: &[&str] = &[
        "txt", "text", "md", "markdown", "png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "doc",
        "docx", "xls", "xlsx", "ppt", "pptx", "pdf", "csv", "json", "yaml", "yml", "toml", "ini",
        "log", "zip", "rar", "7z",
    ];

    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| SUPPORTED_EXTENSIONS.contains(&ext.to_lowercase().as_str()))
        .unwrap_or(false)
}

fn get_file_icon(path: &Path) -> Option<String> {
    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())?
        .to_lowercase();
    let icon = match extension.as_str() {
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "svg" => "🖼️",
        "md" | "markdown" | "txt" | "text" | "log" => "📄",
        "doc" | "docx" => "📝",
        "xls" | "xlsx" | "csv" => "📊",
        "ppt" | "pptx" => "📽️",
        "pdf" => "📕",
        "json" | "yaml" | "yml" | "toml" | "ini" => "⚙️",
        "zip" | "rar" | "7z" => "🗜️",
        _ => "📁",
    };

    Some(icon.to_string())
}

fn build_desktop_file_info(path: &Path, include_icon: bool) -> Option<DesktopFileInfo> {
    if !path.is_file() || !is_supported_desktop_file(path) {
        return None;
    }
    let title = path.file_name()?.to_string_lossy().to_string();
    let content = path.to_string_lossy().to_string();
    let metadata = fs::metadata(path).ok();
    let size = metadata.as_ref().map(|value| value.len());
    let created = metadata
        .as_ref()
        .and_then(|value| value.created().ok())
        .and_then(system_time_to_iso);
    let modified = metadata
        .as_ref()
        .and_then(|value| value.modified().ok())
        .and_then(system_time_to_iso);
    let now = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();

    Some(DesktopFileInfo {
        id: format!("desktop-file:{}", content),
        title,
        content,
        icon: include_icon
            .then(|| resolve_desktop_file_icon(path))
            .flatten(),
        source_mtime: get_file_modified_timestamp(path),
        size,
        created,
        modified,
        last_indexed_at: now,
    })
}

const DESKTOP_INDEX_MAX_DEPTH: usize = 3;

fn desktop_file_paths(desktop: &Path, start: &Path) -> Vec<PathBuf> {
    let Ok(relative) = start.strip_prefix(desktop) else {
        return Vec::new();
    };
    let Some(remaining_depth) = DESKTOP_INDEX_MAX_DEPTH.checked_sub(relative.components().count())
    else {
        return Vec::new();
    };
    if start
        .ancestors()
        .take_while(|parent| *parent != desktop)
        .any(|parent| parent.is_symlink())
    {
        return Vec::new();
    }

    WalkDir::new(start)
        .max_depth(remaining_depth)
        .follow_links(false)
        .follow_root_links(start == desktop)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_file() && is_supported_desktop_file(entry.path()))
        .map(|entry| entry.into_path())
        .collect()
}

fn scan_desktop_files_with_progress(progress_owner: Option<&str>) -> Vec<DesktopFileInfo> {
    let Some(desktop_path) = desktop_dir() else {
        warn!("未找到桌面目录，跳过桌面文件索引");
        return Vec::new();
    };

    let mut files = Vec::new();
    let mut current_paths = Vec::new();
    let source_paths = desktop_file_paths(&desktop_path, &desktop_path);
    let total = source_paths.len();

    if let Some(owner) = progress_owner {
        crate::window::emit_scan_progress_for(
            owner,
            "index",
            "正在扫描桌面文件...",
            0,
            total.max(1),
            "",
        );
    }

    for (index, path) in source_paths.iter().enumerate() {
        if let Some(file) = build_desktop_file_info(path, true) {
            current_paths.push(file.content.clone());
            files.push(file);
        }
        if let Some(owner) = progress_owner {
            crate::window::emit_scan_progress_for(
                owner,
                "index",
                "正在扫描桌面文件...",
                index + 1,
                total.max(1),
                path.file_name()
                    .and_then(|name| name.to_str())
                    .unwrap_or_default(),
            );
        }
    }

    cleanup_missing_desktop_file_icons(&current_paths);

    files
}

fn scan_desktop_files() -> Vec<DesktopFileInfo> {
    scan_desktop_files_with_progress(None)
}

fn load_desktop_files() -> Vec<DesktopFileInfo> {
    if let Some(files) = load_desktop_files_from_db() {
        return files;
    }

    let files = scan_desktop_files();
    persist_desktop_files_cache(&files);
    files
}

fn persist_desktop_files_cache(files: &[DesktopFileInfo]) {
    let records = desktop_file_records(files);

    if let Err(e) = db::upsert_desktop_file_cache(&records) {
        warn!("保存桌面文件缓存失败: {}", e);
    }
}

fn desktop_file_records(files: &[DesktopFileInfo]) -> Vec<DesktopFileCacheRecord> {
    files
        .iter()
        .map(|file| DesktopFileCacheRecord {
            id: file.id.clone(),
            title: file.title.clone(),
            content: file.content.clone(),
            icon: file.icon.clone(),
            source_mtime: file.source_mtime,
            size: file.size,
            created: file.created.clone(),
            modified: file.modified.clone(),
            last_indexed_at: file.last_indexed_at,
        })
        .collect()
}

fn load_desktop_files_from_db() -> Option<Vec<DesktopFileInfo>> {
    let records = db::load_all_desktop_file_cache().ok()?;
    if records.is_empty() {
        return None;
    }

    Some(
        records
            .into_iter()
            .map(|record| DesktopFileInfo {
                id: record.id,
                title: record.title,
                content: record.content,
                icon: record.icon,
                source_mtime: record.source_mtime,
                size: record.size,
                created: record.created,
                modified: record.modified,
                last_indexed_at: record.last_indexed_at,
            })
            .collect(),
    )
}

fn set_desktop_files_memory_cache(files: Vec<DesktopFileInfo>) {
    if let Ok(mut cache) = DESKTOP_FILES_CACHE.lock() {
        *cache = Some(files);
    }
}

/// 启动时做轻量对账：只为新增或指纹变化的文件读取元数据/系统图标，
/// 未变化项直接复用数据库记录，不再“先清表 + 全量图标提取”。
pub fn initialize_desktop_files_cache_with_count() -> usize {
    if DESKTOP_FILES_INITIALIZED.swap(true, Ordering::AcqRel) {
        return load_desktop_files_from_db()
            .map(|files| files.len())
            .unwrap_or_default();
    }

    match reconcile_desktop_files_cache() {
        Ok(count) => count,
        Err(error) => {
            DESKTOP_FILES_INITIALIZED.store(false, Ordering::Release);
            warn!("增量校验桌面文件索引失败: {}", error);
            0
        }
    }
}

fn reconcile_desktop_files_cache() -> Result<usize, String> {
    let _write = DESKTOP_INDEX_WRITE.lock().unwrap();
    db::ensure_plugin_storage("desktop-files").map_err(|e| e.to_string())?;
    let existing = load_desktop_files_from_db().unwrap_or_default();
    let existing_by_path = existing
        .into_iter()
        .map(|item| (item.content.clone(), item))
        .collect::<HashMap<_, _>>();

    let Some(desktop_path) = desktop_dir() else {
        return Ok(0);
    };
    let mut current = Vec::new();
    let mut changed = Vec::new();
    let mut seen = HashSet::new();

    for path in desktop_file_paths(&desktop_path, &desktop_path) {
        let path = path.as_path();
        let path_text = path.to_string_lossy().to_string();
        seen.insert(path_text.clone());
        let source_mtime = get_file_modified_timestamp(path);
        let size = path.metadata().ok().map(|metadata| metadata.len());
        if let Some(existing) = existing_by_path.get(&path_text) {
            if existing.source_mtime == source_mtime && existing.size == size {
                current.push(existing.clone());
                continue;
            }
        }
        if let Some(file) = build_desktop_file_info(path, true) {
            changed.push(file.clone());
            current.push(file);
        }
    }

    let removed_ids = existing_by_path
        .values()
        .filter(|item| !seen.contains(&item.content))
        .map(|item| item.id.clone())
        .collect::<Vec<_>>();
    if !removed_ids.is_empty() || !changed.is_empty() {
        db::apply_desktop_file_cache_changes(&desktop_file_records(&changed), &removed_ids)
            .map_err(|e| e.to_string())?;
    }

    let current_paths = current
        .iter()
        .map(|item| item.content.clone())
        .collect::<Vec<_>>();
    cleanup_missing_desktop_file_icons(&current_paths);
    let count = current.len();
    set_desktop_files_memory_cache(current);
    let _ = db::mark_index_success("desktop-files", 1, 1);
    Ok(count)
}

fn affected_desktop_files(desktop: &Path, affected_paths: &HashSet<PathBuf>) -> Vec<PathBuf> {
    affected_paths
        .iter()
        .filter(|path| {
            !path
                .ancestors()
                .skip(1)
                .any(|parent| affected_paths.contains(parent))
        })
        .flat_map(|path| desktop_file_paths(desktop, path))
        .collect()
}

fn desktop_file_was_removed(
    path: &Path,
    affected_paths: &HashSet<PathBuf>,
    current_paths: &HashSet<&Path>,
) -> bool {
    !current_paths.contains(path)
        && path
            .ancestors()
            .any(|parent| affected_paths.contains(parent))
}

/// 对照变更后的文件系统，同步受影响的文件与目录。
pub fn sync_desktop_file_changes(
    desktop: &Path,
    affected_paths: &HashSet<PathBuf>,
) -> Result<(usize, usize), String> {
    let _write = DESKTOP_INDEX_WRITE.lock().unwrap();
    db::ensure_plugin_storage("desktop-files").map_err(|e| e.to_string())?;
    let existing = load_desktop_files_from_db().unwrap_or_default();
    let paths = affected_desktop_files(desktop, affected_paths);
    let updates = paths
        .iter()
        .filter_map(|path| build_desktop_file_info(path, true))
        .collect::<Vec<_>>();
    let current_paths = updates
        .iter()
        .map(|item| Path::new(&item.content))
        .collect::<HashSet<_>>();

    let removed_items = existing
        .iter()
        .filter(|item| {
            desktop_file_was_removed(Path::new(&item.content), affected_paths, &current_paths)
        })
        .collect::<Vec<_>>();
    let removed_ids = removed_items
        .iter()
        .map(|item| item.id.clone())
        .collect::<Vec<_>>();

    if !removed_ids.is_empty() || !updates.is_empty() {
        db::apply_desktop_file_cache_changes(&desktop_file_records(&updates), &removed_ids)
            .map_err(|e| e.to_string())?;
    }
    for item in &removed_items {
        let key = desktop_file_icon_cache_key(&item.content);
        let _ = db::delete_icon_from_cache(&key);
        crate::icon::remove_icon_cache_for_path(&item.content);
    }

    set_desktop_files_memory_cache(load_desktop_files_from_db().unwrap_or_default());
    let _ = db::mark_index_success("desktop-files", 1, 1);
    Ok((updates.len(), removed_ids.len()))
}

pub fn refresh_missing_desktop_file_icons() -> usize {
    if !crate::icon::is_icon_cache_enabled() {
        return 0;
    }
    let generation = DESKTOP_ICON_REBUILD_GENERATION.fetch_add(1, Ordering::AcqRel) + 1;
    let _write = DESKTOP_INDEX_WRITE.lock().unwrap();

    let mut files = load_desktop_files_from_db().unwrap_or_default();
    let total_files = files.len();
    let total = files.iter().filter(|file| file.icon.is_none()).count();
    if total == 0 {
        return 0;
    }
    crate::window::emit_scan_progress_for(
        "desktop-files",
        "icons",
        "正在加载桌面文件图标...",
        0,
        total,
        "",
    );
    let mut changed = Vec::new();
    let mut current = 0usize;
    for file in &mut files {
        if !desktop_icon_rebuild_active(generation) {
            break;
        }
        if file.icon.is_some() {
            continue;
        }
        let path = Path::new(&file.content);
        if let Some(icon) = resolve_desktop_file_icon(path) {
            file.icon = Some(icon);
            changed.push(file.clone());
        }
        current += 1;
        crate::window::emit_scan_progress_for(
            "desktop-files",
            "icons",
            "正在加载桌面文件图标...",
            current,
            total,
            &file.title,
        );
    }
    if !desktop_icon_rebuild_active(generation) {
        return 0;
    }
    if !changed.is_empty() {
        if let Err(error) = db::upsert_desktop_file_cache(&desktop_file_records(&changed)) {
            warn!("重建桌面文件图标失败: {}", error);
            crate::window::clear_scan_progress_for("desktop-files");
            return 0;
        }
    }
    let count = changed.len();
    if desktop_icon_rebuild_active(generation) {
        set_desktop_files_memory_cache(files);
        crate::window::emit_scan_complete_for("desktop-files", 0, 0, total_files);
    }
    count
}

pub fn refresh_desktop_files_cache() {
    let _ = refresh_desktop_files_cache_with_count();
}

pub fn refresh_desktop_files_cache_with_count() -> usize {
    refresh_desktop_files_cache_with_count_internal(None)
}

pub fn refresh_desktop_files_cache_with_progress(owner: &str) -> usize {
    refresh_desktop_files_cache_with_count_internal(Some(owner))
}

fn refresh_desktop_files_cache_with_count_internal(progress_owner: Option<&str>) -> usize {
    let _write = DESKTOP_INDEX_WRITE.lock().unwrap();
    if let Err(e) = db::ensure_plugin_storage("desktop-files") {
        warn!("初始化桌面文件插件存储失败: {}", e);
        return 0;
    }

    let files = scan_desktop_files_with_progress(progress_owner);
    let count = files.len();
    let records = desktop_file_records(&files);
    if let Err(e) = db::replace_desktop_file_cache(&records) {
        warn!("原子替换桌面文件缓存失败: {}", e);
        return 0;
    }
    if let Ok(mut cache) = DESKTOP_FILES_CACHE.lock() {
        *cache = Some(files);
    }
    DESKTOP_FILES_INITIALIZED.store(true, Ordering::Release);
    let _ = db::mark_index_success("desktop-files", 1, 1);
    count
}

#[tauri::command]
pub fn refresh_desktop_files_cache_cmd(app_handle: AppHandle) -> Result<(), String> {
    crate::app_config::require_plugin_enabled(&app_handle, "desktop-files")?;
    db::ensure_plugin_storage("desktop-files").map_err(|e| e.to_string())?;
    refresh_desktop_files_cache();
    Ok(())
}

#[tauri::command]
pub fn search_desktop_files(
    app_handle: AppHandle,
    query: String,
) -> Result<Vec<SearchResult>, String> {
    crate::app_config::require_plugin_enabled(&app_handle, "desktop-files")?;
    db::ensure_plugin_storage("desktop-files").map_err(|e| e.to_string())?;

    let cache = DESKTOP_FILES_CACHE.lock().unwrap();
    let cache = if cache.is_some() {
        cache
    } else {
        drop(cache);
        let _write = DESKTOP_INDEX_WRITE.lock().unwrap();
        let mut cache = DESKTOP_FILES_CACHE.lock().unwrap();
        cache.get_or_insert_with(load_desktop_files);
        cache
    };

    let files = cache.as_deref().unwrap_or_default();
    let results = fuzzy_search(
        files,
        &query,
        |file: &DesktopFileInfo| &file.title,
        |file: &DesktopFileInfo| &file.content,
    );

    Ok(results
        .into_iter()
        .take(20)
        .map(|(file, score)| {
            let file_path = file.content.clone();
            let size = file.size.unwrap_or_default();
            let created = file.created.clone();
            let modified = file.modified.clone();

            SearchResult {
                id: file.id,
                title: file.title,
                content: file.content,
                summarize: "file".to_string(),
                icon: file.icon.unwrap_or_default(),
                score,
                file_path: Some(file_path),
                metadata: Some(serde_json::json!({
                    "size": size,
                    "created": created,
                    "modified": modified,
                })),
            }
        })
        .collect())
}

fn file_extension(path: &Path) -> String {
    path.extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase()
}

fn is_text_preview_extension(ext: &str) -> bool {
    matches!(
        ext,
        "txt"
            | "text"
            | "md"
            | "markdown"
            | "json"
            | "yaml"
            | "yml"
            | "toml"
            | "ini"
            | "log"
            | "csv"
    )
}

fn is_image_preview_extension(ext: &str) -> bool {
    matches!(ext, "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "svg")
}

fn truncate_preview_text(text: String, max_chars: usize) -> (String, bool) {
    let truncated = text.chars().count() > max_chars;
    if truncated {
        (text.chars().take(max_chars).collect::<String>(), true)
    } else {
        (text, false)
    }
}

const MAX_PREVIEW_CHARS: usize = 30_000;

fn read_text_preview(reader: impl Read) -> Result<(String, bool), String> {
    // A UTF-8 character takes up to four bytes. Leave room for one extra
    // character to detect truncation without reading the rest of the file.
    let mut bytes = Vec::new();
    reader
        .take(((MAX_PREVIEW_CHARS + 1) * 4) as u64)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("读取文本文件失败: {error}"))?;

    match String::from_utf8(bytes) {
        Ok(text) => Ok(truncate_preview_text(text, MAX_PREVIEW_CHARS)),
        Err(error) => {
            let valid_len = error.utf8_error().valid_up_to();
            let valid_prefix = std::str::from_utf8(&error.as_bytes()[..valid_len])
                .map_err(|error| format!("读取文本文件失败: {error}"))?;
            if valid_prefix.chars().count() >= MAX_PREVIEW_CHARS {
                return Ok((valid_prefix.chars().take(MAX_PREVIEW_CHARS).collect(), true));
            }
            Err(format!("读取文本文件失败: {error}"))
        }
    }
}

fn system_time_to_iso(time: SystemTime) -> Option<String> {
    let datetime = chrono::DateTime::<chrono::Utc>::from(time);
    Some(datetime.to_rfc3339())
}

#[tauri::command]
pub async fn preview_desktop_file(
    app_handle: AppHandle,
    file_path: String,
) -> Result<DesktopFilePreview, String> {
    crate::app_config::require_plugin_enabled(&app_handle, "desktop-files")?;
    tauri::async_runtime::spawn_blocking(move || read_desktop_file_preview(file_path))
        .await
        .map_err(|error| error.to_string())?
}

fn read_desktop_file_preview(file_path: String) -> Result<DesktopFilePreview, String> {
    let path = Path::new(&file_path);
    if !path.exists() {
        return Err(format!("文件不存在: {}", file_path));
    }

    if !path.is_file() {
        return Err(format!("不是文件: {}", file_path));
    }

    let metadata = fs::metadata(path).map_err(|e| format!("读取文件元信息失败: {}", e))?;
    let size = metadata.len();
    let created = metadata.created().ok().and_then(system_time_to_iso);
    let modified = metadata.modified().ok().and_then(system_time_to_iso);

    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("未知文件")
        .to_string();
    let extension = file_extension(path);

    if is_image_preview_extension(&extension) {
        let image_url = Some(file_path.clone());

        return Ok(DesktopFilePreview {
            preview_type: "image".to_string(),
            file_path,
            file_name,
            extension,
            text_content: None,
            image_url,
            size,
            created,
            modified,
            truncated: false,
            message: None,
        });
    }

    if is_text_preview_extension(&extension) {
        let file = fs::File::open(path).map_err(|error| format!("打开文本文件失败: {error}"))?;
        let (text_content, truncated) = read_text_preview(file)?;

        return Ok(DesktopFilePreview {
            preview_type: "text".to_string(),
            file_path,
            file_name,
            extension,
            text_content: Some(text_content),
            image_url: None,
            size,
            created,
            modified,
            truncated,
            message: None,
        });
    }

    Ok(DesktopFilePreview {
        preview_type: "unsupported".to_string(),
        file_path,
        file_name,
        extension,
        text_content: None,
        image_url: None,
        size,
        created,
        modified,
        truncated: false,
        message: Some("该文件类型暂不支持快速预览".to_string()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn documents_are_searchable_without_a_preview() {
        let temp = std::env::temp_dir().join(format!("snippets-doc-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&temp).unwrap();

        for extension in ["PDF", "docx", "xlsx", "pptx"] {
            let path = temp.join(format!("document.{extension}"));
            fs::write(&path, "sample").unwrap();
            let indexed = is_supported_desktop_file(&path);
            let preview = read_desktop_file_preview(path.to_string_lossy().into_owned());
            fs::remove_file(path).unwrap();

            let preview = preview.unwrap();
            assert!(indexed);
            assert_eq!(preview.preview_type, "unsupported");
            assert!(preview.text_content.is_none());
        }

        fs::remove_dir(temp).unwrap();
    }

    #[test]
    fn directory_rename_replaces_descendants_within_index_depth() {
        let desktop =
            std::env::temp_dir().join(format!("snippets-desktop-test-{}", uuid::Uuid::new_v4()));
        let old_dir = desktop.join("before");
        let new_dir = desktop.join("after");
        fs::create_dir_all(old_dir.join("nested").join("too-deep")).unwrap();
        fs::write(old_dir.join("nested").join("note.txt"), "note").unwrap();
        fs::write(
            old_dir.join("nested").join("too-deep").join("skip.txt"),
            "skip",
        )
        .unwrap();
        let before = desktop_file_paths(&desktop, &desktop);

        fs::rename(&old_dir, &new_dir).unwrap();
        let new_file = new_dir.join("nested").join("note.txt");
        let affected = HashSet::from([old_dir.clone(), new_dir, new_file.clone()]);
        let updated_files = affected_desktop_files(&desktop, &affected);
        let after = desktop_file_paths(&desktop, &desktop);
        fs::remove_dir_all(&desktop).unwrap();

        assert_eq!(before, vec![old_dir.join("nested").join("note.txt")]);
        assert_eq!(after, vec![new_file.clone()]);
        assert_eq!(updated_files, after);
        let current = updated_files.iter().map(PathBuf::as_path).collect();
        assert!(desktop_file_was_removed(&before[0], &affected, &current));
        assert!(!desktop_file_was_removed(&new_file, &affected, &current));
    }

    #[test]
    fn text_preview_stops_reading_and_keeps_complete_utf8_characters() {
        let content = format!(
            "{}{}{}",
            "📝".repeat(MAX_PREVIEW_CHARS - 1),
            "中",
            "📝".repeat(10_000)
        );
        let mut reader = std::io::Cursor::new(content.as_bytes());
        let (preview, truncated) = read_text_preview(&mut reader).unwrap();

        assert!(truncated);
        assert!(reader.position() < content.len() as u64);
        assert_eq!(preview.chars().count(), MAX_PREVIEW_CHARS);
        assert!(preview.ends_with('中'));
        assert_eq!(
            read_text_preview("中文".as_bytes()).unwrap(),
            ("中文".to_string(), false)
        );
    }
}
