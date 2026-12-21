use std::path::Path;
use std::process::Output;

const PROXY_UNAVAILABLE: &str =
    "Git 代理连接失败，请确认代理服务已启动，或检查此仓库的代理设置后重试。";

fn proxy_unavailable(stderr: &str) -> bool {
    let message = stderr.to_ascii_lowercase();
    message.contains("could not resolve proxy:")
        || message.contains("failed to connect to proxy ")
        || (message.contains(" over proxy ")
            && (message.contains("could not connect to server")
                || message.contains("connection refused")
                || message.contains("connection timed out")))
}

pub(super) fn is_network_error(error: &str) -> bool {
    if error.contains(PROXY_UNAVAILABLE) {
        return true;
    }
    let message = error.to_ascii_lowercase();
    [
        "unable to access",
        "ssl",
        "tls",
        "timeout",
        "connection",
        "network",
        "schannel",
    ]
    .iter()
    .any(|pattern| message.contains(pattern))
}

pub(crate) struct GitCommandRunner<'a> {
    workspace_root: Option<&'a Path>,
}

impl<'a> GitCommandRunner<'a> {
    pub(crate) fn system() -> Self {
        Self {
            workspace_root: None,
        }
    }

    pub(crate) fn in_workspace(workspace_root: &'a Path) -> Self {
        Self {
            workspace_root: Some(workspace_root),
        }
    }

    pub(crate) fn output(&self, args: &[&str], error_context: &str) -> Result<Output, String> {
        let mut command = crate::git_common::git_command();
        command.args(args);

        if let Some(workspace_root) = self.workspace_root {
            command.current_dir(workspace_root);
        }

        let output = command
            .output()
            .map_err(|e| format!("{}: {}", error_context, e))?;

        // Preserve Git's configured network route. A proxy failure must not
        // look like a missing repository or expose the remote URL in the UI.
        if !output.status.success()
            && matches!(args.first().copied(), Some("fetch" | "push" | "ls-remote"))
            && proxy_unavailable(&String::from_utf8_lossy(&output.stderr))
        {
            return Err(PROXY_UNAVAILABLE.into());
        }
        Ok(output)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn proxy_failures_remain_retryable() {
        let error = "fatal: unable to access 'https://example.invalid/notes.git/': Failed to connect to example.invalid:443 over proxy 127.0.0.1 after 0 ms: Could not connect to server";
        assert!(proxy_unavailable(error));
        assert!(proxy_unavailable("Could not resolve proxy: proxy.invalid"));
        assert!(is_network_error(PROXY_UNAVAILABLE));
        assert!(is_network_error(&format!("拉取失败：{PROXY_UNAVAILABLE}")));
        assert!(is_network_error("TLS connection timeout"));
    }

    #[test]
    fn preserves_authentication_and_non_proxy_errors() {
        for failure in [
            "fatal: Authentication failed",
            "fatal: repository not found",
            "Failed to connect to example.invalid port 443: Could not connect to server",
            "CONNECT tunnel failed, response 407",
        ] {
            assert!(!proxy_unavailable(failure));
        }
    }
}
