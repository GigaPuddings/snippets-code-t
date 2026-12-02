use base64::{engine::general_purpose, Engine as _};
mod search_index;
use futures::StreamExt;
use log::{info, warn};
use reqwest::{
    header::{ACCEPT, CACHE_CONTROL},
    Client,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, LazyLock, Mutex,
};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Window};

use std::os::windows::process::CommandExt;

const PLUGIN_ID: &str = "local-ai";
const RUNTIME_PLUGIN_ID: &str = "local-ai-llama-runtime";
// Defaults for persisted settings; model paths must be selected by the user.
const DEFAULT_HOST: &str = "127.0.0.1";
const DEFAULT_PORT: u16 = 39281;
// Internal lifecycle and resource limits, not user-specific configuration.
const HEALTH_TIMEOUT_SECS: u64 = 90;
const IDLE_CHECK_INTERVAL_SECS: u64 = 30;
const CHAT_PARALLEL_SLOTS: u32 = 1;
const CHAT_MAX_ATTACHMENTS: usize = 5;
const CHAT_MAX_TEXT_BYTES: u64 = 1024 * 1024;
const CHAT_MAX_IMAGE_BYTES: u64 = 5 * 1024 * 1024;
const CHAT_MAX_TEXT_CHARS: usize = 40_000;
static SERVICE_STATE: LazyLock<Mutex<LocalAiServiceState>> =
    LazyLock::new(|| Mutex::new(LocalAiServiceState::default()));
static ACTIVE_STREAM_CANCELS: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static ACTIVE_STREAM_WINDOWS: LazyLock<Mutex<HashMap<String, String>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static IDLE_MONITOR_RUNNING: AtomicBool = AtomicBool::new(false);
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiConfig {
    #[serde(default)]
    pub model_dir: String,
    pub model_path: Option<String>,
    pub mmproj_path: Option<String>,
    pub runtime_path: Option<String>,
    pub host: String,
    pub port: u16,
    pub ctx_size: u32,
    pub gpu_layers: i32,
    pub main_gpu: u32,
    pub threads: u32,
    pub batch_size: u32,
    pub ubatch_size: u32,
    pub flash_attn: bool,
    pub kv_offload: bool,
    pub mmap: bool,
    pub auto_start_on_request: bool,
    pub idle_timeout_minutes: u32,
    pub keep_alive: bool,
    pub temperature: f32,
    #[serde(default = "default_top_p")]
    pub top_p: f32,
    #[serde(default = "default_top_k")]
    pub top_k: u32,
    #[serde(default = "default_min_p")]
    pub min_p: f32,
    #[serde(default = "default_repeat_penalty")]
    pub repeat_penalty: f32,
    #[serde(default = "default_repeat_last_n")]
    pub repeat_last_n: u32,
    pub max_tokens: u32,
    pub request_timeout_secs: u32,
}

fn default_top_p() -> f32 {
    0.85
}

fn default_top_k() -> u32 {
    40
}

fn default_min_p() -> f32 {
    0.05
}

fn default_repeat_penalty() -> f32 {
    1.12
}

fn default_repeat_last_n() -> u32 {
    256
}

impl Default for LocalAiConfig {
    fn default() -> Self {
        let available_threads = std::thread::available_parallelism()
            .map(|threads| threads.get() as u32)
            .unwrap_or(4);
        Self {
            model_dir: String::new(),
            model_path: None,
            mmproj_path: None,
            runtime_path: None,
            host: DEFAULT_HOST.to_string(),
            port: DEFAULT_PORT,
            ctx_size: 4096,
            gpu_layers: 28,
            main_gpu: 0,
            threads: available_threads.saturating_sub(2).max(2),
            batch_size: 512,
            ubatch_size: 128,
            flash_attn: false,
            kv_offload: true,
            mmap: true,
            auto_start_on_request: true,
            idle_timeout_minutes: 10,
            keep_alive: false,
            temperature: 0.3,
            top_p: default_top_p(),
            top_k: default_top_k(),
            min_p: default_min_p(),
            repeat_penalty: default_repeat_penalty(),
            repeat_last_n: default_repeat_last_n(),
            max_tokens: 0,
            request_timeout_secs: 600,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiRuntimeStatus {
    pub available: bool,
    pub path: Option<String>,
    pub source: Option<String>,
    pub searched_paths: Vec<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiModelScan {
    pub model_dir: String,
    pub exists: bool,
    pub main_models: Vec<String>,
    pub mmproj_models: Vec<String>,
    pub selected_model_path: Option<String>,
    pub selected_mmproj_path: Option<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiServiceStatus {
    pub running: bool,
    pub healthy: bool,
    pub stopped_for_idle: bool,
    pub auto_start_on_request: bool,
    pub model_scan: LocalAiModelScan,
    pub runtime_available: bool,
    pub pid: Option<u32>,
    pub base_url: String,
    pub model_path: Option<String>,
    pub runtime_path: Option<String>,
    pub ctx_size: u32,
    pub command_line: Option<String>,
    pub active_requests: usize,
    pub idle_timeout_minutes: u32,
    pub keep_alive: bool,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiMessage {
    pub role: String,
    pub content: Value,
}

// Keep the native transport compatible with previously installed plugin bundles,
// whose frontend may prepend context as a second system message.
fn normalize_system_messages(messages: Vec<LocalAiMessage>) -> Vec<LocalAiMessage> {
    let system_count = messages
        .iter()
        .filter(|message| message.role == "system")
        .count();
    if system_count == 0
        || (system_count == 1
            && messages
                .first()
                .is_some_and(|message| message.role == "system"))
    {
        return messages;
    }

    let (system, mut conversation): (Vec<_>, Vec<_>) = messages
        .into_iter()
        .partition(|message| message.role == "system");
    let content = if system.iter().all(|message| message.content.is_string()) {
        Value::String(
            system
                .iter()
                .filter_map(|message| message.content.as_str())
                .collect::<Vec<_>>()
                .join("\n\n"),
        )
    } else {
        let mut parts = Vec::new();
        for (index, message) in system.into_iter().enumerate() {
            if index > 0 {
                parts.push(serde_json::json!({ "type": "text", "text": "\n\n" }));
            }
            match message.content {
                Value::String(text) => {
                    parts.push(serde_json::json!({ "type": "text", "text": text }))
                }
                Value::Array(content) => parts.extend(content),
                content => parts.push(content),
            }
        }
        Value::Array(parts)
    };
    conversation.insert(
        0,
        LocalAiMessage {
            role: "system".to_string(),
            content,
        },
    );
    conversation
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiChatTurn {
    pub id: String,
    pub role: String,
    pub content: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiChatHistory {
    pub id: String,
    pub title: String,
    pub created_at: String,
    pub updated_at: String,
    pub turns: Vec<LocalAiChatTurn>,
    #[serde(default)]
    pub current_node_id: Option<String>,
    #[serde(default)]
    pub messages: Option<Value>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiPickedAttachment {
    pub name: String,
    pub kind: String,
    pub mime: String,
    pub size: u64,
    pub text: Option<String>,
    pub data_url: Option<String>,
    pub truncated: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiChatRequest {
    pub messages: Vec<LocalAiMessage>,
    pub temperature: Option<f32>,
    pub enable_thinking: Option<bool>,
    pub max_tokens: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiChatResponse {
    pub content: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiChatStreamStats {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prompt_tokens: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub completion_tokens: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_tokens: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ctx_size: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub generation_time_ms: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tokens_per_second: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finish_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiChatStreamPayload {
    pub request_id: String,
    pub event: String,
    pub content: Option<String>,
    pub error: Option<String>,
    pub stats: Option<LocalAiChatStreamStats>,
}

#[derive(Default)]
struct LocalAiServiceState {
    child: Option<Child>,
    config: Option<LocalAiConfig>,
    model_path: Option<PathBuf>,
    mmproj_path: Option<PathBuf>,
    runtime_path: Option<String>,
    command_line: Option<String>,
    last_activity: Option<Instant>,
    active_requests: usize,
    last_error: Option<String>,
    stopped_for_idle: bool,
}

struct LocalAiRequestGuard;

impl Drop for LocalAiRequestGuard {
    fn drop(&mut self) {
        if let Ok(mut state) = SERVICE_STATE.lock() {
            state.active_requests = state.active_requests.saturating_sub(1);
            state.last_activity = Some(Instant::now());
        }
    }
}

fn require_plugin(app_handle: &AppHandle) -> Result<(), String> {
    crate::app_config::require_plugin_enabled(app_handle, PLUGIN_ID)
}

fn local_ai_state_file(app_handle: &AppHandle, file_name: &str) -> PathBuf {
    let data_dir = crate::json_config::get_data_dir(app_handle);
    let state_dir = data_dir.join("state").join("plugins").join(PLUGIN_ID);
    let target = state_dir.join(file_name);
    if let Err(error) = crate::json_config::recover_atomic_file(&target) {
        log::warn!("[LocalAI] 恢复状态文件失败 {}: {}", target.display(), error);
    }
    target
}

fn config_path(app_handle: &AppHandle) -> PathBuf {
    local_ai_state_file(app_handle, "local-ai.json")
}

fn app_json_chat_histories(app_handle: &AppHandle) -> Vec<LocalAiChatHistory> {
    crate::json_config::get_app_config_value(app_handle, "local_ai_chat_histories")
        .unwrap_or_default()
}

fn save_app_json_chat_histories(
    app_handle: &AppHandle,
    histories: &[LocalAiChatHistory],
) -> Result<(), String> {
    crate::json_config::set_app_config_value(app_handle, "local_ai_chat_histories", histories)
}

fn load_chat_histories(app_handle: &AppHandle) -> Vec<LocalAiChatHistory> {
    app_json_chat_histories(app_handle)
}

fn persist_chat_histories(
    app_handle: &AppHandle,
    histories: &[LocalAiChatHistory],
) -> Result<(), String> {
    save_app_json_chat_histories(app_handle, histories)
}

#[derive(Serialize, Deserialize)]
struct StoredLocalAiConfig {
    #[serde(flatten)]
    config: LocalAiConfig,
    #[serde(default, rename = "explicitOutputLimit")]
    explicit_output_limit: bool,
}

fn read_config(app_handle: &AppHandle) -> LocalAiConfig {
    let path = config_path(app_handle);
    let Some(stored) = fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str::<StoredLocalAiConfig>(&content).ok())
    else {
        return LocalAiConfig::default();
    };
    let mut config = stored.config;
    if !stored.explicit_output_limit && config.max_tokens == 1024 {
        config.max_tokens = 0;
    }
    config
}

fn write_config(app_handle: &AppHandle, config: &LocalAiConfig) -> Result<(), String> {
    let path = config_path(app_handle);
    let json = serde_json::to_string_pretty(&StoredLocalAiConfig {
        config: config.clone(),
        explicit_output_limit: true,
    })
    .map_err(|error| format!("序列化本地 AI 配置失败: {}", error))?;
    crate::json_config::write_text_atomic(&path, &json)
        .map_err(|error| format!("写入本地 AI 配置失败 {}: {}", path.to_string_lossy(), error))
}

fn display_path(path: &Path) -> String {
    path.to_string_lossy().to_string()
}

fn base_url(config: &LocalAiConfig) -> String {
    format!("http://{}:{}", config.host, config.port)
}

fn completion_token_limit(config: &LocalAiConfig, request_max_tokens: Option<u32>) -> i64 {
    let limit = request_max_tokens.unwrap_or(config.max_tokens);
    if limit == 0 {
        -1
    } else {
        i64::from(limit)
    }
}

fn quote_command_part(value: &str) -> String {
    if value.is_empty()
        || value
            .chars()
            .any(|ch| ch.is_whitespace() || matches!(ch, '"' | '\'' | '&' | '|' | '<' | '>'))
    {
        format!("\"{}\"", value.replace('"', "\\\""))
    } else {
        value.to_string()
    }
}

fn format_command_line(program: &Path, args: &[String]) -> String {
    std::iter::once(quote_command_part(&display_path(program)))
        .chain(args.iter().map(|arg| quote_command_part(arg)))
        .collect::<Vec<_>>()
        .join(" ")
}

fn log_path(app_handle: &AppHandle) -> PathBuf {
    let dir = app_handle
        .path()
        .app_log_dir()
        .unwrap_or_else(|_| crate::json_config::get_data_dir(app_handle).join("logs"));
    let _ = fs::create_dir_all(&dir);
    dir.join("local-ai-llama-server.log")
}

fn candidate_runtime_paths(
    app_handle: &AppHandle,
    config: &LocalAiConfig,
) -> Vec<(PathBuf, String)> {
    let mut paths = Vec::new();

    if let Some(path) = config
        .runtime_path
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        paths.push((PathBuf::from(path), "config:runtimePath".to_string()));
    }

    for env_name in ["SNIPPETS_LOCAL_AI_LLAMA_SERVER", "LLAMA_SERVER_PATH"] {
        if let Ok(value) = std::env::var(env_name) {
            if !value.trim().is_empty() {
                paths.push((PathBuf::from(value), format!("env:{}", env_name)));
            }
        }
    }

    for plugin_id in [RUNTIME_PLUGIN_ID, PLUGIN_ID] {
        for relative in [
            "resources/llama/llama-server.exe",
            "resources/llama/bin/llama-server.exe",
        ] {
            if let Ok(Some(path)) = crate::app_config::get_local_plugin_resource_path(
                app_handle.clone(),
                plugin_id.to_string(),
                relative.to_string(),
            ) {
                paths.push((
                    PathBuf::from(path),
                    format!("plugin:{}:{}", plugin_id, relative),
                ));
            }
        }
    }

    if let Ok(resource_dir) = app_handle.path().resource_dir() {
        let resource_dir: PathBuf = resource_dir;
        for relative in [
            "resources/llama/llama-server.exe",
            "llama/llama-server.exe",
            "llama/bin/llama-server.exe",
        ] {
            paths.push((
                resource_dir.join(relative),
                format!("resource:{}", relative),
            ));
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        for relative in [
            "plugin-registry/packages/local-ai-llama-runtime/resources/llama/llama-server.exe",
            "plugin-registry/packages/local-ai/resources/llama/llama-server.exe",
            "src-tauri/resources/llama/llama-server.exe",
        ] {
            paths.push((cwd.join(relative), format!("dev:{}", relative)));
        }
    }

    let search_dirs = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf))
        .into_iter()
        .chain(std::env::current_dir().ok());
    let path = std::env::var_os("PATH").unwrap_or_default();
    paths.extend(
        search_dirs
            .chain(std::env::split_paths(&path))
            .map(|dir| (dir.join("llama-server.exe"), "PATH".to_string())),
    );
    paths
}

fn find_llama_server(
    app_handle: &AppHandle,
    config: &LocalAiConfig,
) -> (Option<(PathBuf, String)>, Vec<String>) {
    let candidates = candidate_runtime_paths(app_handle, config);
    let mut searched_paths = Vec::new();

    for (path, source) in candidates {
        searched_paths.push(display_path(&path));
        if path.is_file() {
            let path = std::path::absolute(&path).unwrap_or(path);
            return (Some((path, source)), searched_paths);
        }
    }

    (None, searched_paths)
}

fn is_gguf_file(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.eq_ignore_ascii_case("gguf"))
        .unwrap_or(false)
}

fn is_mmproj_file(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.to_ascii_lowercase().contains("mmproj"))
        .unwrap_or(false)
}

fn scan_model_dir(config: &LocalAiConfig) -> LocalAiModelScan {
    let model_dir = config.model_dir.trim();
    let directory = Path::new(model_dir);
    let exists = !model_dir.is_empty() && directory.is_dir();
    let mut main_models = Vec::new();
    let mut mmproj_models = Vec::new();
    if model_dir.is_empty() {
        // Older configurations can contain standalone file paths without a directory.
        for (configured, projector, models) in [
            (&config.model_path, false, &mut main_models),
            (&config.mmproj_path, true, &mut mmproj_models),
        ] {
            if let Some(path) = configured.as_deref().map(str::trim).map(Path::new) {
                if path.is_file() && is_gguf_file(path) && is_mmproj_file(path) == projector {
                    models.push(display_path(path));
                }
            }
        }
    } else if let Ok(entries) = fs::read_dir(directory) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() || !is_gguf_file(&path) {
                continue;
            }
            if is_mmproj_file(&path) {
                mmproj_models.push(display_path(&path));
            } else {
                main_models.push(display_path(&path));
            }
        }
    }
    main_models.sort();
    mmproj_models.sort();

    let selected_model_path = select_scanned_model(&main_models, config.model_path.as_deref());
    let selected_mmproj_path = select_scanned_model(&mmproj_models, config.mmproj_path.as_deref());
    let message = if selected_model_path.is_some() {
        None
    } else if model_dir.is_empty() {
        Some("请先在本地 AI 设置中选择模型目录和主模型".to_string())
    } else if !exists {
        Some("模型目录不存在，请在本地 AI 设置中重新选择".to_string())
    } else if !main_models.is_empty() {
        Some("请选择要使用的主模型".to_string())
    } else {
        Some("未找到主模型 GGUF 文件；下载中的 .part 文件不会被加载".to_string())
    };

    LocalAiModelScan {
        model_dir: model_dir.to_string(),
        exists,
        main_models,
        mmproj_models,
        selected_model_path,
        selected_mmproj_path,
        message,
    }
}

fn select_scanned_model(models: &[String], configured: Option<&str>) -> Option<String> {
    // Null retains automatic selection for existing configs. An empty string
    // records an explicitly cleared selection.
    if configured == Some("") {
        return None;
    }
    configured
        .and_then(|path| {
            let path = Path::new(path.trim());
            models
                .iter()
                .find(|candidate| Path::new(candidate) == path)
                .or_else(|| {
                    let canonical = path.canonicalize().ok()?;
                    models.iter().find(|candidate| {
                        Path::new(candidate)
                            .canonicalize()
                            .is_ok_and(|path| path == canonical)
                    })
                })
        })
        .or_else(|| models.first())
        .cloned()
}

fn resolve_model_paths(
    app_handle: &AppHandle,
    config: &LocalAiConfig,
) -> Result<(PathBuf, Option<PathBuf>), String> {
    let scan = scan_model_dir(config);
    let model_path = scan
        .selected_model_path
        .map(PathBuf::from)
        .filter(|path| path.is_file())
        .and_then(|path| std::path::absolute(path).ok())
        .ok_or_else(|| {
            if crate::config::get_language_internal(app_handle) == "en-US" {
                "No local AI model is available. Open Settings → Local AI, select a folder containing GGUF files, and choose a main model.".to_string()
            } else {
                "暂无可用的本地 AI 模型。请前往「设置 → 本地 AI」，选择包含 GGUF 文件的目录和主模型。".to_string()
            }
        })?;

    let mmproj_path = scan
        .selected_mmproj_path
        .map(PathBuf::from)
        .filter(|path| path.is_file())
        .and_then(|path| std::path::absolute(path).ok());
    Ok((model_path, mmproj_path))
}

fn build_server_args(
    config: &LocalAiConfig,
    model_path: &Path,
    mmproj_path: Option<&Path>,
) -> Vec<String> {
    let mut args = vec![
        "--host".to_string(),
        config.host.clone(),
        "--port".to_string(),
        config.port.to_string(),
        "--model".to_string(),
        display_path(model_path),
        "--ctx-size".to_string(),
        config.ctx_size.to_string(),
        "--parallel".to_string(),
        CHAT_PARALLEL_SLOTS.to_string(),
        "--threads".to_string(),
        config.threads.to_string(),
        "--batch-size".to_string(),
        config.batch_size.to_string(),
        "--ubatch-size".to_string(),
        config.ubatch_size.to_string(),
        "--n-gpu-layers".to_string(),
        config.gpu_layers.to_string(),
        "--main-gpu".to_string(),
        config.main_gpu.to_string(),
    ];

    if let Some(mmproj_path) = mmproj_path {
        args.push("--mmproj".to_string());
        args.push(display_path(mmproj_path));
    }
    if config.flash_attn {
        args.push("--flash-attn".to_string());
        args.push("on".to_string());
    }
    if !config.kv_offload {
        args.push("--no-kv-offload".to_string());
    }
    if !config.mmap {
        args.push("--no-mmap".to_string());
    }

    args
}

fn server_command(program: &Path) -> Command {
    let mut command = Command::new(program);
    command.creation_flags(0x08000000);
    command
}

fn local_service_client(timeout: Duration) -> Result<Client, reqwest::Error> {
    // llama-server only listens on loopback, even when a system proxy is enabled.
    Client::builder().no_proxy().timeout(timeout).build()
}

async fn health_check_url(base_url: &str) -> bool {
    let url = format!("{}/health", base_url.trim_end_matches('/'));
    let Ok(client) = local_service_client(Duration::from_secs(3)) else {
        return false;
    };

    client
        .get(url)
        .send()
        .await
        .map(|response| response.status().is_success())
        .unwrap_or(false)
}

async fn server_context_size(base_url: &str) -> Option<u32> {
    let url = format!("{}/props", base_url.trim_end_matches('/'));
    let client = local_service_client(Duration::from_secs(3)).ok()?;
    let value = client
        .get(url)
        .send()
        .await
        .ok()?
        .json::<Value>()
        .await
        .ok()?;
    get_u32_field(&value, "n_ctx")
        .or_else(|| {
            value
                .get("default_generation_settings")
                .and_then(|settings| get_u32_field(settings, "n_ctx"))
        })
        .or_else(|| {
            value
                .get("slots")
                .and_then(|slots| slots.as_array())
                .and_then(|slots| slots.first())
                .and_then(|slot| get_u32_field(slot, "n_ctx"))
        })
        .or_else(|| {
            value
                .get("data")
                .and_then(|data| data.as_array())
                .and_then(|models| models.first())
                .and_then(|model| model.get("meta"))
                .and_then(|meta| get_u32_field(meta, "n_ctx"))
        })
        .or_else(|| {
            value
                .get("data")
                .and_then(|data| data.as_array())
                .and_then(|models| models.first())
                .and_then(|model| get_u32_field(model, "n_ctx"))
        })
}

async fn wait_until_healthy(base_url: &str, timeout: Duration) -> bool {
    let started = Instant::now();
    while started.elapsed() < timeout {
        if health_check_url(base_url).await {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(700)).await;
    }
    false
}

fn is_child_running_locked(state: &mut LocalAiServiceState) -> bool {
    match state.child.as_mut() {
        Some(child) => match child.try_wait() {
            Ok(Some(status)) => {
                state.last_error = Some(format!("llama-server 已退出: {}", status));
                state.child = None;
                false
            }
            Ok(None) => true,
            Err(error) => {
                state.last_error = Some(format!("检查 llama-server 状态失败: {}", error));
                false
            }
        },
        None => false,
    }
}

fn stop_child_locked(state: &mut LocalAiServiceState) {
    if let Some(mut child) = state.child.take() {
        let pid = child.id();
        let _ = child.kill();
        let _ = child.wait();
        info!("[Plugin:local-ai] stopped llama-server pid={}", pid);
    }
    state.active_requests = 0;
    state.stopped_for_idle = false;
}

fn stop_orphan_llama_server_on_port(port: u16, model_path: &Path) -> bool {
    let script = r#"
$port = [int]$env:LOCAL_AI_PORT
$model = ''
if ($env:LOCAL_AI_MODEL_PATH) {
  $model = $env:LOCAL_AI_MODEL_PATH.ToLowerInvariant()
}
$listeners = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
foreach ($listener in $listeners) {
  $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction SilentlyContinue
  if (-not $process -or -not $process.CommandLine) { continue }
  $commandLine = $process.CommandLine.ToLowerInvariant()
  $isLlamaServer = $commandLine.Contains('llama-server')
  $isLocalAiRuntime = $commandLine.Contains('local-ai-llama-runtime')
  $isSameModel = $model.Length -gt 0 -and $commandLine.Contains($model)
  if ($isLlamaServer -and ($isLocalAiRuntime -or $isSameModel)) {
    Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
    Write-Output $process.ProcessId
  }
}
"#;
    let mut command = Command::new("powershell");
    command
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .env("LOCAL_AI_PORT", port.to_string())
        .env("LOCAL_AI_MODEL_PATH", display_path(model_path));
    command.creation_flags(0x08000000);

    match command.output() {
        Ok(output) if output.status.success() => {
            let stdout = String::from_utf8_lossy(&output.stdout);
            let stopped_pids = stdout
                .lines()
                .map(str::trim)
                .filter(|line| !line.is_empty())
                .collect::<Vec<_>>();
            if stopped_pids.is_empty() {
                false
            } else {
                info!(
                    "[Plugin:local-ai] stopped orphan llama-server pid(s) on port {}: {}",
                    port,
                    stopped_pids.join(", ")
                );
                true
            }
        }
        Ok(output) => {
            warn!(
                "[Plugin:local-ai] orphan llama-server cleanup failed: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            );
            false
        }
        Err(error) => {
            warn!(
                "[Plugin:local-ai] orphan llama-server cleanup could not run: {}",
                error
            );
            false
        }
    }
}

fn start_idle_monitor() {
    if IDLE_MONITOR_RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }

    tauri::async_runtime::spawn(async {
        loop {
            tokio::time::sleep(Duration::from_secs(IDLE_CHECK_INTERVAL_SECS)).await;
            let mut should_stop_monitor = false;
            if let Ok(mut state) = SERVICE_STATE.lock() {
                if !is_child_running_locked(&mut state) {
                    should_stop_monitor = true;
                } else if let Some(config) = state.config.clone() {
                    let idle_timeout = config.idle_timeout_minutes;
                    let should_stop = !config.keep_alive
                        && idle_timeout > 0
                        && state.active_requests == 0
                        && state
                            .last_activity
                            .map(|last| {
                                last.elapsed() >= Duration::from_secs(idle_timeout as u64 * 60)
                            })
                            .unwrap_or(false);
                    if should_stop {
                        info!(
                            "[Plugin:local-ai] idle timeout reached, stopping service after {} minutes",
                            idle_timeout
                        );
                        stop_child_locked(&mut state);
                        state.stopped_for_idle = true;
                        should_stop_monitor = true;
                    }
                }
                if should_stop_monitor {
                    IDLE_MONITOR_RUNNING.store(false, Ordering::SeqCst);
                }
            } else {
                IDLE_MONITOR_RUNNING.store(false, Ordering::SeqCst);
                should_stop_monitor = true;
            }

            if should_stop_monitor {
                break;
            }
        }
    });
}

fn mark_request_started() -> LocalAiRequestGuard {
    if let Ok(mut state) = SERVICE_STATE.lock() {
        state.active_requests += 1;
        state.last_activity = Some(Instant::now());
    }
    LocalAiRequestGuard
}

fn register_active_stream(request_id: &str, window_label: &str, cancel_flag: Arc<AtomicBool>) {
    if let Ok(mut cancels) = ACTIVE_STREAM_CANCELS.lock() {
        cancels.insert(request_id.to_string(), cancel_flag);
    }
    if let Ok(mut windows) = ACTIVE_STREAM_WINDOWS.lock() {
        windows.insert(request_id.to_string(), window_label.to_string());
    }
}

fn has_active_streams() -> bool {
    ACTIVE_STREAM_CANCELS
        .lock()
        .map(|streams| !streams.is_empty())
        .unwrap_or(false)
}

fn remove_active_stream(request_id: &str) {
    if let Ok(mut cancels) = ACTIVE_STREAM_CANCELS.lock() {
        cancels.remove(request_id);
    }
    if let Ok(mut windows) = ACTIVE_STREAM_WINDOWS.lock() {
        windows.remove(request_id);
    }
}

async fn wait_for_stream_cancel(cancel_flag: &AtomicBool) {
    while !cancel_flag.load(Ordering::Relaxed) {
        tokio::time::sleep(Duration::from_millis(40)).await;
    }
}

/// 窗口销毁时取消属于该窗口的生成，避免 WebView 已关闭但后端仍持续推理。
pub fn cancel_streams_for_window(window_label: &str) -> usize {
    let request_ids = match ACTIVE_STREAM_WINDOWS.lock() {
        Ok(windows) => windows
            .iter()
            .filter(|(_, owner)| owner == &window_label)
            .map(|(request_id, _)| request_id.clone())
            .collect::<Vec<_>>(),
        Err(error) => {
            warn!(
                "[Plugin:local-ai] window stream ownership lock failed: {}",
                error
            );
            return 0;
        }
    };

    let mut cancelled = 0;
    if let Ok(cancels) = ACTIVE_STREAM_CANCELS.lock() {
        for request_id in request_ids {
            if let Some(flag) = cancels.get(&request_id) {
                flag.store(true, Ordering::Relaxed);
                cancelled += 1;
            }
        }
    }
    if cancelled > 0 {
        info!(
            "[Plugin:local-ai] cancelled {} active stream(s) for destroyed window={}",
            cancelled, window_label
        );
    }
    cancelled
}

fn normalize_service_config(mut config: LocalAiConfig) -> LocalAiConfig {
    if config.host.trim().is_empty() {
        config.host = DEFAULT_HOST.to_string();
    }
    if config.port == 0 {
        config.port = DEFAULT_PORT;
    }
    config
}

fn service_config_matches(running: &LocalAiConfig, desired: &LocalAiConfig) -> bool {
    running.runtime_path == desired.runtime_path
        && running.host == desired.host
        && running.port == desired.port
        && running.ctx_size == desired.ctx_size
        && running.gpu_layers == desired.gpu_layers
        && running.main_gpu == desired.main_gpu
        && running.threads == desired.threads
        && running.batch_size == desired.batch_size
        && running.ubatch_size == desired.ubatch_size
        && running.flash_attn == desired.flash_attn
        && running.kv_offload == desired.kv_offload
        && running.mmap == desired.mmap
}

fn service_command_matches(command_line: Option<&str>) -> bool {
    command_line
        .map(|command_line| command_line.contains("--parallel"))
        .unwrap_or(false)
}

async fn ensure_service_running(
    app_handle: &AppHandle,
    config: &LocalAiConfig,
) -> Result<(), String> {
    let desired = normalize_service_config(config.clone());
    let (model_path, mmproj_path) = resolve_model_paths(app_handle, &desired)?;
    let should_start = {
        let mut state = SERVICE_STATE
            .lock()
            .map_err(|error| format!("本地 AI 服务状态锁定失败: {}", error))?;
        let running = is_child_running_locked(&mut state);
        if !running {
            true
        } else {
            let config_matches = state
                .config
                .as_ref()
                .map(|running_config| service_config_matches(running_config, &desired))
                .unwrap_or(false);
            let command_matches = service_command_matches(state.command_line.as_deref());
            if config_matches
                && command_matches
                && state.model_path.as_deref() == Some(model_path.as_path())
                && state.mmproj_path == mmproj_path
            {
                return Ok(());
            }
            if state.active_requests > 0 {
                return Err("本地 AI 运行配置已变更，请等待当前请求结束后再重试".to_string());
            }
            warn!(
                "[Plugin:local-ai] restarting llama-server because running config or startup args differ from saved config"
            );
            stop_child_locked(&mut state);
            true
        }
    };
    if !should_start {
        return Ok(());
    }
    if !desired.auto_start_on_request {
        return Err("本地 AI 服务未启动，请先在本地 AI 设置中启动服务".to_string());
    }

    start_service_inner(app_handle, desired).await.map(|_| ())
}

async fn start_service_inner(
    app_handle: &AppHandle,
    config: LocalAiConfig,
) -> Result<LocalAiServiceStatus, String> {
    // Validation and spawn can fail before a child exists for the status poller to inspect.
    let result = start_llama_server(app_handle, config).await;
    if let Err(error) = &result {
        if let Ok(mut state) = SERVICE_STATE.lock() {
            if state.child.is_none() {
                state.stopped_for_idle = false;
                state.last_error = Some(error.clone());
            }
        }
    }
    result
}

async fn start_llama_server(
    app_handle: &AppHandle,
    mut config: LocalAiConfig,
) -> Result<LocalAiServiceStatus, String> {
    config = normalize_service_config(config);
    if config.host != "127.0.0.1" && config.host != "localhost" {
        return Err("本地 AI 服务仅允许绑定 127.0.0.1 或 localhost".to_string());
    }

    let (model_path, mmproj_path) = resolve_model_paths(app_handle, &config)?;
    let (runtime, _) = find_llama_server(app_handle, &config);
    let (runtime_path, runtime_source) = runtime.ok_or_else(|| {
        "未找到 llama-server.exe，请安装 local-ai-llama-runtime 资源包或手动指定路径".to_string()
    })?;
    let args = build_server_args(&config, &model_path, mmproj_path.as_deref());
    let command_line = format_command_line(&runtime_path, &args);
    let runtime_dir = runtime_path.parent().map(Path::to_path_buf);
    let log_path = log_path(app_handle);
    let log_stdout = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .map_err(|error| format!("创建本地 AI 日志失败: {}", error))?;
    let log_stderr = log_stdout
        .try_clone()
        .map_err(|error| format!("创建本地 AI 日志句柄失败: {}", error))?;

    {
        let mut state = SERVICE_STATE
            .lock()
            .map_err(|error| format!("本地 AI 服务状态锁定失败: {}", error))?;
        stop_child_locked(&mut state);
        state.last_error = None;
    }
    if stop_orphan_llama_server_on_port(config.port, &model_path) {
        tokio::time::sleep(Duration::from_millis(500)).await;
    }

    let mut command = server_command(&runtime_path);
    command
        .args(&args)
        .stdout(Stdio::from(log_stdout))
        .stderr(Stdio::from(log_stderr))
        .stdin(Stdio::null());
    if let Some(runtime_dir) = runtime_dir.as_ref() {
        command.current_dir(runtime_dir);
    }

    info!(
        "[Plugin:local-ai] starting llama-server source={} command={}",
        runtime_source, command_line
    );
    let child = command.spawn().map_err(|error| {
        format!(
            "启动 llama-server 失败: {}。如果是 CUDA runtime/driver mismatch，请更换匹配 CUDA 13.0/13.1 的 llama.cpp 运行包或升级显卡驱动。日志: {}",
            error,
            display_path(&log_path)
        )
    })?;
    let pid = child.id();

    {
        let mut state = SERVICE_STATE
            .lock()
            .map_err(|error| format!("本地 AI 服务状态锁定失败: {}", error))?;
        state.child = Some(child);
        state.config = Some(config.clone());
        state.model_path = Some(model_path);
        state.mmproj_path = mmproj_path;
        state.runtime_path = Some(display_path(&runtime_path));
        state.command_line = Some(command_line);
        state.last_activity = Some(Instant::now());
        state.active_requests = 0;
    }

    let url = base_url(&config);
    let healthy = wait_until_healthy(&url, Duration::from_secs(HEALTH_TIMEOUT_SECS)).await;
    if !healthy {
        let mut state = SERVICE_STATE
            .lock()
            .map_err(|error| format!("本地 AI 服务状态锁定失败: {}", error))?;
        let error = format!(
            "llama-server 启动后未通过健康检查，请查看日志: {}",
            display_path(&log_path)
        );
        state.last_error = Some(error.clone());
        stop_child_locked(&mut state);
        return Err(error);
    }

    start_idle_monitor();
    info!("[Plugin:local-ai] llama-server healthy pid={}", pid);
    local_ai_get_status(app_handle.clone()).await
}

async fn chat_completion(
    app_handle: &AppHandle,
    messages: Vec<LocalAiMessage>,
    temperature: Option<f32>,
    max_tokens: Option<u32>,
    enable_thinking: Option<bool>,
) -> Result<String, String> {
    require_plugin(app_handle)?;
    if messages.is_empty() {
        return Err("消息不能为空".to_string());
    }

    let config = read_config(app_handle);
    ensure_service_running(app_handle, &config).await?;
    let _guard = mark_request_started();

    let client = local_service_client(Duration::from_secs(config.request_timeout_secs as u64))
        .map_err(|error| format!("创建本地 AI 请求客户端失败: {}", error))?;
    let url = format!("{}/v1/chat/completions", base_url(&config));
    let body = serde_json::json!({
        "model": "local-ai",
        "messages": normalize_system_messages(messages),
        "temperature": temperature.unwrap_or(config.temperature),
        "top_p": config.top_p,
        "top_k": config.top_k,
        "min_p": config.min_p,
        "repeat_penalty": config.repeat_penalty,
        "repeat_last_n": config.repeat_last_n,
        "max_tokens": completion_token_limit(&config, max_tokens),
        "chat_template_kwargs": {
            "enable_thinking": enable_thinking.unwrap_or(false)
        },
        "cache_prompt": true,
        "timings_per_token": true,
        "stream": false
    });

    let response = client
        .post(url)
        .json(&body)
        .send()
        .await
        .map_err(|error| format!("请求本地 AI 服务失败: {}", error))?;
    let status = response.status();
    let value = response
        .json::<Value>()
        .await
        .map_err(|error| format!("解析本地 AI 响应失败: {}", error))?;
    if !status.is_success() {
        return Err(format!("本地 AI 服务返回错误 {}: {}", status, value));
    }

    value
        .get("choices")
        .and_then(|choices| choices.as_array())
        .and_then(|choices| choices.first())
        .and_then(|choice| choice.get("message"))
        .and_then(|message| message.get("content"))
        .and_then(|content| content.as_str())
        .map(|content| content.trim().to_string())
        .filter(|content| !content.is_empty())
        .ok_or_else(|| "本地 AI 响应中没有可用内容".to_string())
}

fn emit_chat_stream(
    window: &Window,
    request_id: &str,
    event: &str,
    content: Option<String>,
    error: Option<String>,
    stats: Option<LocalAiChatStreamStats>,
) {
    let _ = window.emit(
        "local-ai-chat-stream",
        LocalAiChatStreamPayload {
            request_id: request_id.to_string(),
            event: event.to_string(),
            content,
            error,
            stats,
        },
    );
}

fn get_u32_field(value: &Value, key: &str) -> Option<u32> {
    value
        .get(key)
        .and_then(|field| field.as_u64())
        .and_then(|number| u32::try_from(number).ok())
}

fn get_f64_field(value: &Value, key: &str) -> Option<f64> {
    value.get(key).and_then(|field| field.as_f64())
}

fn extract_stream_stats(value: &Value, ctx_size: Option<u32>) -> Option<LocalAiChatStreamStats> {
    let usage = value.get("usage");
    let timings = value.get("timings");
    let finish_reason = value
        .get("choices")
        .and_then(|choices| choices.as_array())
        .and_then(|choices| choices.first())
        .and_then(|choice| choice.get("finish_reason"))
        .and_then(|reason| reason.as_str())
        .filter(|reason| !reason.is_empty())
        .map(str::to_string);
    let prompt_tokens = usage
        .and_then(|usage| get_u32_field(usage, "prompt_tokens"))
        .or_else(|| timings.and_then(|timings| get_u32_field(timings, "prompt_n")));
    let completion_tokens = usage
        .and_then(|usage| get_u32_field(usage, "completion_tokens"))
        .or_else(|| timings.and_then(|timings| get_u32_field(timings, "predicted_n")));
    let total_tokens = usage
        .and_then(|usage| get_u32_field(usage, "total_tokens"))
        .or_else(|| {
            prompt_tokens
                .zip(completion_tokens)
                .map(|(prompt, completion)| prompt + completion)
        });
    let generation_time_ms = timings.and_then(|timings| get_f64_field(timings, "predicted_ms"));
    let tokens_per_second =
        timings.and_then(|timings| get_f64_field(timings, "predicted_per_second"));

    if prompt_tokens.is_none()
        && completion_tokens.is_none()
        && total_tokens.is_none()
        && generation_time_ms.is_none()
        && tokens_per_second.is_none()
        && finish_reason.is_none()
    {
        return None;
    }

    Some(LocalAiChatStreamStats {
        prompt_tokens,
        completion_tokens,
        total_tokens,
        ctx_size,
        generation_time_ms,
        tokens_per_second,
        finish_reason,
    })
}

fn extract_stream_delta(
    value: &Value,
    reasoning_open: &mut bool,
    enable_thinking: bool,
) -> Option<String> {
    let message = value
        .get("choices")
        .and_then(|choices| choices.as_array())
        .and_then(|choices| choices.first())
        .and_then(|choice| choice.get("delta").or_else(|| choice.get("message")))?;

    if let Some(reasoning) = message
        .get("reasoning_content")
        .and_then(|content| content.as_str())
        .filter(|content| !content.is_empty())
    {
        if !enable_thinking {
            return None;
        }
        if *reasoning_open {
            return Some(reasoning.to_string());
        }
        *reasoning_open = true;
        return Some(format!("<think>{}", reasoning));
    }

    value
        .get("choices")
        .and_then(|choices| choices.as_array())
        .and_then(|choices| choices.first())
        .and_then(|choice| choice.get("delta").or_else(|| choice.get("message")))
        .and_then(|message| message.get("content"))
        .and_then(|content| content.as_str())
        .filter(|content| !content.is_empty())
        .map(|content| {
            if *reasoning_open {
                *reasoning_open = false;
                format!("</think>\n\n{}", content)
            } else {
                content.to_string()
            }
        })
}

async fn chat_completion_stream(
    app_handle: &AppHandle,
    window: Window,
    request_id: String,
    messages: Vec<LocalAiMessage>,
    temperature: Option<f32>,
    max_tokens: Option<u32>,
    enable_thinking: Option<bool>,
) -> Result<String, String> {
    require_plugin(app_handle)?;
    if messages.is_empty() {
        return Err("消息不能为空".to_string());
    }

    let cancel_flag = Arc::new(AtomicBool::new(false));
    register_active_stream(&request_id, window.label(), Arc::clone(&cancel_flag));
    crate::tray::set_ai_response_status(app_handle, true);
    let config = read_config(app_handle);
    let service_result = tokio::select! {
        result = ensure_service_running(app_handle, &config) => Some(result),
        _ = wait_for_stream_cancel(cancel_flag.as_ref()) => None,
    };
    match service_result {
        Some(Ok(())) => {}
        Some(Err(error)) => {
            remove_active_stream(&request_id);
            return Err(error);
        }
        None => {
            // start_service_inner may already have spawned and registered the
            // child before its health wait was cancelled. Keep the normal idle
            // lifecycle active so that tracked process is not left orphaned.
            start_idle_monitor();
            emit_chat_stream(&window, &request_id, "done", None, None, None);
            remove_active_stream(&request_id);
            return Ok(String::new());
        }
    }
    let _guard = mark_request_started();

    let request_ctx_size = server_context_size(&base_url(&config)).await;
    emit_chat_stream(
        &window,
        &request_id,
        "stats",
        None,
        None,
        Some(LocalAiChatStreamStats {
            prompt_tokens: None,
            completion_tokens: None,
            total_tokens: None,
            ctx_size: request_ctx_size,
            generation_time_ms: None,
            tokens_per_second: None,
            finish_reason: None,
        }),
    );

    let client = local_service_client(Duration::from_secs(config.request_timeout_secs as u64))
        .map_err(|error| format!("创建本地 AI 请求客户端失败: {}", error))?;
    let url = format!("{}/v1/chat/completions", base_url(&config));
    let body = serde_json::json!({
        "model": "local-ai",
        "messages": normalize_system_messages(messages),
        "temperature": temperature.unwrap_or(config.temperature),
        "top_p": config.top_p,
        "top_k": config.top_k,
        "min_p": config.min_p,
        "repeat_penalty": config.repeat_penalty,
        "repeat_last_n": config.repeat_last_n,
        "max_tokens": completion_token_limit(&config, max_tokens),
        "chat_template_kwargs": {
            "enable_thinking": enable_thinking.unwrap_or(false)
        },
        "cache_prompt": true,
        "timings_per_token": true,
        "stream": true,
        "stream_options": {
            "include_usage": true
        }
    });

    let response_result = tokio::select! {
        response = client
            .post(url)
            .header(ACCEPT, "text/event-stream")
            .header(CACHE_CONTROL, "no-cache")
            .json(&body)
            .send() => Some(response),
        _ = wait_for_stream_cancel(cancel_flag.as_ref()) => None,
    };
    let Some(response_result) = response_result else {
        emit_chat_stream(&window, &request_id, "done", None, None, None);
        remove_active_stream(&request_id);
        return Ok(String::new());
    };
    let response = match response_result {
        Ok(response) => response,
        Err(error) => {
            remove_active_stream(&request_id);
            return Err(format!("请求本地 AI 服务失败: {}", error));
        }
    };
    let status = response.status();
    if !status.is_success() {
        let value = response
            .text()
            .await
            .unwrap_or_else(|error| format!("读取错误响应失败: {}", error));
        remove_active_stream(&request_id);
        return Err(format!("本地 AI 服务返回错误 {}: {}", status, value));
    }

    let mut stream = response.bytes_stream();
    let mut buffer = String::new();
    let mut content = String::new();
    let mut reasoning_open = false;
    loop {
        if cancel_flag.load(Ordering::Relaxed) {
            if reasoning_open {
                content.push_str("</think>");
                emit_chat_stream(
                    &window,
                    &request_id,
                    "delta",
                    Some("</think>".to_string()),
                    None,
                    None,
                );
            }
            emit_chat_stream(&window, &request_id, "done", None, None, None);
            remove_active_stream(&request_id);
            return Ok(content.trim().to_string());
        }

        // 不直接无限等待下一个 SSE 分片。窗口销毁后即使模型暂时没有输出，
        // 也能在短轮询内丢弃 HTTP 流，释放请求计数并允许服务进入空闲回收。
        let next_chunk = tokio::select! {
            chunk = stream.next() => chunk,
            _ = tokio::time::sleep(Duration::from_millis(100)) => continue,
        };
        let Some(chunk) = next_chunk else {
            break;
        };

        let chunk = chunk.map_err(|error| format!("读取本地 AI 流失败: {}", error))?;
        buffer.push_str(&String::from_utf8_lossy(&chunk));

        while let Some(index) = buffer.find('\n') {
            let line = buffer[..index].trim().to_string();
            buffer = buffer[index + 1..].to_string();
            if line.is_empty() || !line.starts_with("data:") {
                continue;
            }

            let data = line.trim_start_matches("data:").trim();
            if data == "[DONE]" {
                if reasoning_open {
                    let delta = "</think>".to_string();
                    content.push_str(&delta);
                    emit_chat_stream(&window, &request_id, "delta", Some(delta), None, None);
                }
                emit_chat_stream(&window, &request_id, "done", None, None, None);
                remove_active_stream(&request_id);
                return Ok(content.trim().to_string());
            }

            let value = serde_json::from_str::<Value>(data)
                .map_err(|error| format!("解析本地 AI 流响应失败: {}", error))?;
            if let Some(stats) = extract_stream_stats(&value, request_ctx_size) {
                emit_chat_stream(&window, &request_id, "stats", None, None, Some(stats));
            }
            if let Some(delta) = extract_stream_delta(
                &value,
                &mut reasoning_open,
                enable_thinking.unwrap_or(false),
            ) {
                content.push_str(&delta);
                emit_chat_stream(&window, &request_id, "delta", Some(delta), None, None);
            }
        }
    }

    remove_active_stream(&request_id);
    if !content.trim().is_empty() {
        if reasoning_open {
            emit_chat_stream(
                &window,
                &request_id,
                "delta",
                Some("</think>".to_string()),
                None,
                None,
            );
        }
        return Err("本地 AI 流在完成前断开，已保留已生成内容。".to_string());
    }
    Err("本地 AI 响应中没有可用内容".to_string())
}

fn language_label(value: &str) -> &str {
    match value {
        "auto" => "auto-detected language",
        "zh" => "Simplified Chinese",
        "zh_tw" => "Traditional Chinese",
        "en" => "English",
        "ja" => "Japanese",
        "ko" => "Korean",
        "fr" => "French",
        "de" => "German",
        "ru" => "Russian",
        "es" => "Spanish",
        "pt_pt" => "Portuguese (Portugal)",
        "pt_br" => "Portuguese (Brazil)",
        "vi" => "Vietnamese",
        "id" => "Indonesian",
        "th" => "Thai",
        "ar" => "Arabic",
        _ => value,
    }
}

pub async fn translate_text(
    app_handle: AppHandle,
    text: String,
    from: String,
    to: String,
) -> Result<String, String> {
    let system_prompt = format!(
        "You are a precise translation engine. Translate from {} to {}. Preserve Markdown, code fences, inline code, URLs, numbers, and line breaks. Return only the translated text, with no explanations.",
        language_label(&from),
        language_label(&to)
    );
    let messages = vec![
        LocalAiMessage {
            role: "system".to_string(),
            content: Value::String(system_prompt),
        },
        LocalAiMessage {
            role: "user".to_string(),
            content: Value::String(text),
        },
    ];
    chat_completion(&app_handle, messages, Some(0.2), None, Some(false)).await
}

#[tauri::command]
pub fn local_ai_get_config(app_handle: AppHandle) -> Result<LocalAiConfig, String> {
    require_plugin(&app_handle)?;
    Ok(read_config(&app_handle))
}

#[tauri::command]
pub fn local_ai_save_config(
    app_handle: AppHandle,
    config: LocalAiConfig,
) -> Result<LocalAiConfig, String> {
    require_plugin(&app_handle)?;
    write_config(&app_handle, &config)?;
    if let Ok(mut state) = SERVICE_STATE.lock() {
        if let Some(running_config) = state.config.as_mut() {
            running_config.auto_start_on_request = config.auto_start_on_request;
            running_config.idle_timeout_minutes = config.idle_timeout_minutes;
            running_config.keep_alive = config.keep_alive;
        }
    }
    Ok(config)
}

#[tauri::command]
pub fn local_ai_scan_models(
    app_handle: AppHandle,
    config: Option<LocalAiConfig>,
) -> Result<LocalAiModelScan, String> {
    require_plugin(&app_handle)?;
    let config = config.unwrap_or_else(|| read_config(&app_handle));
    Ok(scan_model_dir(&config))
}

#[tauri::command]
pub fn local_ai_get_runtime_status(app_handle: AppHandle) -> Result<LocalAiRuntimeStatus, String> {
    require_plugin(&app_handle)?;
    let config = read_config(&app_handle);
    let (runtime, searched_paths) = find_llama_server(&app_handle, &config);
    Ok(match runtime {
        Some((path, source)) => LocalAiRuntimeStatus {
            available: true,
            path: Some(display_path(&path)),
            source: Some(source),
            searched_paths,
            message: None,
        },
        None => LocalAiRuntimeStatus {
            available: false,
            path: None,
            source: None,
            searched_paths,
            message: Some("未找到 llama-server.exe".to_string()),
        },
    })
}

#[tauri::command]
pub async fn local_ai_get_status(app_handle: AppHandle) -> Result<LocalAiServiceStatus, String> {
    require_plugin(&app_handle)?;
    let config = normalize_service_config(read_config(&app_handle));
    let model_scan = scan_model_dir(&config);
    let (runtime, _) = find_llama_server(&app_handle, &config);
    let (
        running,
        pid,
        model_path,
        runtime_path,
        status_config,
        ctx_size,
        command_line,
        active_requests,
        last_error,
        stopped_for_idle,
    ) = {
        let mut state = SERVICE_STATE
            .lock()
            .map_err(|error| format!("本地 AI 服务状态锁定失败: {}", error))?;
        let running = is_child_running_locked(&mut state);
        let pid = state.child.as_ref().filter(|_| running).map(Child::id);
        let status_config = if running {
            state.config.clone().unwrap_or_else(|| config.clone())
        } else {
            config.clone()
        };
        let ctx_size = status_config.ctx_size;
        (
            running,
            pid,
            state
                .model_path
                .as_deref()
                .filter(|path| running && path.is_file())
                .map(display_path),
            state.runtime_path.clone().filter(|_| running),
            status_config,
            ctx_size,
            state.command_line.clone().filter(|_| running),
            state.active_requests,
            state.last_error.clone(),
            state.stopped_for_idle,
        )
    };
    let url = base_url(&status_config);
    let healthy = if running {
        health_check_url(&url).await
    } else {
        false
    };
    let ctx_size = if healthy {
        server_context_size(&url).await.unwrap_or(ctx_size)
    } else {
        ctx_size
    };

    Ok(LocalAiServiceStatus {
        running,
        healthy,
        stopped_for_idle,
        auto_start_on_request: config.auto_start_on_request,
        model_scan,
        runtime_available: runtime.is_some(),
        pid,
        base_url: url,
        model_path,
        runtime_path: runtime_path.or_else(|| runtime.map(|(path, _)| display_path(&path))),
        ctx_size,
        command_line,
        active_requests,
        idle_timeout_minutes: config.idle_timeout_minutes,
        keep_alive: config.keep_alive,
        last_error,
    })
}

#[tauri::command]
pub async fn local_ai_start_service(
    app_handle: AppHandle,
    config: Option<LocalAiConfig>,
) -> Result<LocalAiServiceStatus, String> {
    require_plugin(&app_handle)?;
    let config = match config {
        Some(config) => {
            write_config(&app_handle, &config)?;
            config
        }
        None => read_config(&app_handle),
    };
    start_service_inner(&app_handle, config).await
}

#[tauri::command]
pub async fn local_ai_restart_service(
    app_handle: AppHandle,
) -> Result<LocalAiServiceStatus, String> {
    require_plugin(&app_handle)?;
    local_ai_stop_service(app_handle.clone())?;
    local_ai_start_service(app_handle, None).await
}

#[tauri::command]
pub fn local_ai_stop_service(app_handle: AppHandle) -> Result<(), String> {
    require_plugin(&app_handle)?;
    let config = read_config(&app_handle);
    stop_service_now();
    if let Ok((model_path, _)) = resolve_model_paths(&app_handle, &config) {
        stop_orphan_llama_server_on_port(config.port, &model_path);
    }
    Ok(())
}

#[tauri::command]
pub async fn local_ai_count_prompt_tokens(
    app_handle: AppHandle,
    messages: Vec<LocalAiMessage>,
    enable_thinking: bool,
) -> Result<Option<usize>, String> {
    require_plugin(&app_handle)?;
    if !messages.iter().all(|m| m.content.is_string()) {
        return Ok(None);
    }
    let url = base_url(&read_config(&app_handle));
    let client = local_service_client(Duration::from_secs(2)).map_err(|e| e.to_string())?;
    async fn post(client: &Client, url: String, body: Value) -> Option<Value> {
        client
            .post(url)
            .json(&body)
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?
            .json()
            .await
            .ok()
    }
    let template = serde_json::json!({
        "messages": normalize_system_messages(messages),
        "chat_template_kwargs": { "enable_thinking": enable_thinking }
    });
    let Some(rendered) = post(&client, format!("{url}/apply-template"), template).await else {
        return Ok(None);
    };
    let Some(prompt) = rendered.get("prompt").and_then(Value::as_str) else {
        return Ok(None);
    };
    let tokens = post(
        &client,
        format!("{url}/tokenize"),
        serde_json::json!({
            "content": prompt, "add_special": false, "parse_special": true
        }),
    )
    .await;
    Ok(tokens
        .as_ref()
        .and_then(|v| v["tokens"].as_array())
        .map(Vec::len))
}

#[tauri::command]
pub async fn local_ai_chat(
    app_handle: AppHandle,
    request: LocalAiChatRequest,
) -> Result<LocalAiChatResponse, String> {
    let content = chat_completion(
        &app_handle,
        request.messages,
        request.temperature,
        request.max_tokens,
        request.enable_thinking,
    )
    .await?;
    Ok(LocalAiChatResponse { content })
}

#[tauri::command]
pub async fn local_ai_chat_stream(
    app_handle: AppHandle,
    window: Window,
    request: LocalAiChatRequest,
    request_id: String,
) -> Result<LocalAiChatResponse, String> {
    let result = match chat_completion_stream(
        &app_handle,
        window.clone(),
        request_id.clone(),
        request.messages,
        request.temperature,
        request.max_tokens,
        request.enable_thinking,
    )
    .await
    {
        Ok(content) => Ok(LocalAiChatResponse { content }),
        Err(error) => {
            remove_active_stream(&request_id);
            emit_chat_stream(
                &window,
                &request_id,
                "error",
                None,
                Some(error.clone()),
                None,
            );
            Err(error)
        }
    };
    crate::tray::set_ai_response_status(&app_handle, has_active_streams());
    result
}

#[tauri::command]
pub fn local_ai_cancel_chat_stream(
    app_handle: AppHandle,
    request_id: String,
) -> Result<bool, String> {
    require_plugin(&app_handle)?;
    let cancels = ACTIVE_STREAM_CANCELS
        .lock()
        .map_err(|error| format!("本地 AI 取消状态锁定失败: {}", error))?;
    if let Some(flag) = cancels.get(&request_id) {
        flag.store(true, Ordering::Relaxed);
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub async fn local_ai_translate(
    app_handle: AppHandle,
    text: String,
    from: String,
    to: String,
) -> Result<String, String> {
    translate_text(app_handle, text, from, to).await
}

fn picked_attachment_error(
    name: String,
    kind: &str,
    mime: &str,
    size: u64,
    error: &str,
) -> LocalAiPickedAttachment {
    LocalAiPickedAttachment {
        name,
        kind: kind.to_string(),
        mime: mime.to_string(),
        size,
        text: None,
        data_url: None,
        truncated: false,
        error: Some(error.to_string()),
    }
}

fn read_picked_attachment(path: &str) -> LocalAiPickedAttachment {
    let file_path = Path::new(path);
    let name = file_path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or(path)
        .to_string();
    let extension = file_path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let size = fs::metadata(file_path)
        .map(|metadata| metadata.len())
        .unwrap_or_default();

    let image_mime = match extension.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        _ => None,
    };
    if let Some(mime) = image_mime {
        if size > CHAT_MAX_IMAGE_BYTES {
            return picked_attachment_error(name, "image", mime, size, "image-too-large");
        }
        return match fs::read(file_path) {
            Ok(bytes) => LocalAiPickedAttachment {
                name,
                kind: "image".to_string(),
                mime: mime.to_string(),
                size,
                text: None,
                data_url: Some(format!(
                    "data:{};base64,{}",
                    mime,
                    general_purpose::STANDARD.encode(bytes)
                )),
                truncated: false,
                error: None,
            },
            Err(_) => picked_attachment_error(name, "image", mime, size, "read-failed"),
        };
    }

    let is_text = matches!(
        extension.as_str(),
        "txt"
            | "md"
            | "json"
            | "csv"
            | "html"
            | "css"
            | "js"
            | "ts"
            | "tsx"
            | "vue"
            | "rs"
            | "py"
            | "java"
            | "go"
            | "yaml"
            | "yml"
            | "toml"
            | "xml"
            | "log"
    );
    if is_text {
        if size > CHAT_MAX_TEXT_BYTES {
            return picked_attachment_error(name, "text", "text/plain", size, "text-too-large");
        }
        return match fs::read(file_path) {
            Ok(bytes) => {
                let content = String::from_utf8_lossy(&bytes);
                let mut chars = content.chars();
                let text = chars.by_ref().take(CHAT_MAX_TEXT_CHARS).collect();
                LocalAiPickedAttachment {
                    name,
                    kind: "text".to_string(),
                    mime: "text/plain".to_string(),
                    size,
                    text: Some(text),
                    data_url: None,
                    truncated: chars.next().is_some(),
                    error: None,
                }
            }
            Err(_) => picked_attachment_error(name, "text", "text/plain", size, "read-failed"),
        };
    }

    let error = if matches!(
        extension.as_str(),
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx"
    ) {
        "unsupported-document"
    } else {
        "unsupported-attachment"
    };
    picked_attachment_error(name, "unsupported", "application/octet-stream", size, error)
}

#[tauri::command]
pub fn local_ai_read_attachment_files(
    app_handle: AppHandle,
    paths: Vec<String>,
) -> Result<Vec<LocalAiPickedAttachment>, String> {
    require_plugin(&app_handle)?;
    if paths.len() > CHAT_MAX_ATTACHMENTS {
        return Err(format!("一次最多读取 {} 个附件", CHAT_MAX_ATTACHMENTS));
    }
    Ok(paths
        .iter()
        .map(|path| read_picked_attachment(path))
        .collect())
}

#[tauri::command]
pub fn local_ai_get_chat_histories(
    app_handle: AppHandle,
) -> Result<Vec<LocalAiChatHistory>, String> {
    require_plugin(&app_handle)?;
    Ok(load_chat_histories(&app_handle))
}

#[tauri::command]
pub fn local_ai_search_chat_histories(
    app_handle: AppHandle,
    query: String,
    deep_search: Option<bool>,
    limit: Option<usize>,
) -> Result<Vec<search_index::ChatSearchHit>, String> {
    require_plugin(&app_handle)?;
    search_index::query(
        &app_handle,
        &query,
        deep_search.unwrap_or(false),
        limit.unwrap_or(20),
    )
}

#[tauri::command]
pub fn local_ai_save_chat_history(
    app_handle: AppHandle,
    history: LocalAiChatHistory,
) -> Result<Vec<LocalAiChatHistory>, String> {
    require_plugin(&app_handle)?;
    let mut histories = load_chat_histories(&app_handle);
    if let Some(index) = histories.iter().position(|item| item.id == history.id) {
        histories[index] = history;
    } else {
        histories.insert(0, history);
    }
    persist_chat_histories(&app_handle, &histories)?;
    search_index::invalidate(&app_handle);
    Ok(histories)
}

#[tauri::command]
pub fn local_ai_delete_chat_history(
    app_handle: AppHandle,
    history_id: String,
) -> Result<Vec<LocalAiChatHistory>, String> {
    require_plugin(&app_handle)?;
    let mut histories = load_chat_histories(&app_handle);
    histories.retain(|item| item.id != history_id);
    persist_chat_histories(&app_handle, &histories)?;
    search_index::invalidate(&app_handle);
    Ok(histories)
}

#[tauri::command]
pub fn local_ai_clear_chat_histories(
    app_handle: AppHandle,
) -> Result<Vec<LocalAiChatHistory>, String> {
    require_plugin(&app_handle)?;
    persist_chat_histories(&app_handle, &[])?;
    search_index::invalidate(&app_handle);
    Ok(Vec::new())
}

pub fn apply_runtime_change(app_handle: &AppHandle, enabled: bool) {
    if !enabled {
        search_index::invalidate(app_handle);
        stop_service_now();
        return;
    }

    info!("[Plugin:local-ai] enabled");
}

pub fn stop_service_now() {
    match SERVICE_STATE.lock() {
        Ok(mut state) => {
            stop_child_locked(&mut state);
            state.last_error = None;
        }
        Err(error) => warn!("[Plugin:local-ai] stop service lock failed: {}", error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_current_directory_and_drops_deleted_model_selections() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let current = root.join("current");
        fs::create_dir_all(&current).unwrap();
        let old = root.join("old.gguf");
        let model = current.join("model.GGUF");
        let projector = current.join("mmproj.gguf");
        for path in [&old, &model, &projector, &current.join("next.gguf.part")] {
            fs::write(path, []).unwrap();
        }
        let mut config = LocalAiConfig {
            model_dir: display_path(&current),
            model_path: Some(display_path(&old)),
            mmproj_path: Some(display_path(&projector)),
            ..LocalAiConfig::default()
        };
        let initial = scan_model_dir(&config);
        let cleared = LocalAiConfig {
            model_path: Some(String::new()),
            ..config.clone()
        };
        let without_main_model = scan_model_dir(&cleared);
        config.mmproj_path = Some(String::new());
        let without_projector = scan_model_dir(&config);
        fs::remove_file(&model).unwrap();
        fs::remove_file(&projector).unwrap();
        let after_delete = scan_model_dir(&config);
        let replacement = current.join("replacement.gguf");
        fs::write(&replacement, []).unwrap();
        let after_add = scan_model_dir(&config);
        fs::remove_dir_all(&current).unwrap();
        let after_remove = scan_model_dir(&config);
        config.model_dir.clear();
        let legacy = scan_model_dir(&config);
        fs::remove_dir_all(&root).unwrap();

        assert_eq!(initial.selected_model_path, Some(display_path(&model)));
        assert_eq!(initial.selected_mmproj_path, Some(display_path(&projector)));
        assert_eq!(without_main_model.main_models, vec![display_path(&model)]);
        assert!(without_main_model.selected_model_path.is_none());
        assert_eq!(
            without_projector.mmproj_models,
            vec![display_path(&projector)]
        );
        assert!(without_projector.selected_mmproj_path.is_none());
        assert!(after_delete.main_models.is_empty());
        assert!(after_delete.selected_model_path.is_none());
        assert!(after_delete.selected_mmproj_path.is_none());
        assert_eq!(
            after_add.selected_model_path,
            Some(display_path(&replacement))
        );
        assert!(!after_remove.exists);
        assert!(after_remove.selected_model_path.is_none());
        assert_eq!(legacy.main_models, vec![display_path(&old)]);
        assert_eq!(legacy.selected_model_path, Some(display_path(&old)));
    }
}
