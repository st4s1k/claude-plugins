use std::fs;
use std::path::Path;
use std::{env, fmt};
use std::time::Duration;

use reqwest::blocking::{Client, RequestBuilder};
use serde_json::Value;

use crate::config::{home, Config};

const TIMEOUT: Duration = Duration::from_secs(20);
const LONG: Duration = Duration::from_secs(60);

pub const NO_LOGIN: &str =
    "no Jira login: set JIRA_SITE, JIRA_EMAIL and JIRA_TOKEN (or save them in ~/.config/ticketboard/jira.env)";
pub const OPEN_PERMS: &str =
    "jira.env permissions are too open: run chmod 600 ~/.config/ticketboard/jira.env";
pub const NON_HTTPS: &str =
    "refusing non-HTTPS Jira site: set JIRA_SITE to an https:// URL";
const LOGIN_HINT: &str = "check JIRA_EMAIL and JIRA_TOKEN (or ~/.config/ticketboard/jira.env)";

pub struct Login {
    pub email: String,
    pub token: String,
}

struct Credentials {
    site: Option<String>,
    email: Option<String>,
    token: Option<String>,
}

impl Credentials {
    fn from_env() -> Credentials {
        let get = |name: &str| {
            env::var(name)
                .ok()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        };
        Credentials {
            site: get("JIRA_SITE"),
            email: get("JIRA_EMAIL"),
            token: get("JIRA_TOKEN"),
        }
    }

    fn from_file(path: &Path) -> Result<Credentials, Fail> {
        #[cfg(unix)]
        if let Ok(meta) = fs::metadata(path) {
            use std::os::unix::fs::PermissionsExt;
            if meta.permissions().mode() & 0o077 != 0 {
                return Err(Fail::NoLogin(OPEN_PERMS.into()));
            }
        }
        let Ok(text) = fs::read_to_string(path) else {
            return Ok(Credentials {
                site: None,
                email: None,
                token: None,
            });
        };
        Ok(Self::parse(&text))
    }

    fn parse(text: &str) -> Credentials {
        let value = |name: &str| {
            text.lines()
                .map(|line| line.trim())
                .filter(|line| !line.starts_with('#'))
                .map(|line| line.trim_start_matches("export ").trim())
                .filter_map(|line| line.split_once('='))
                .find(|(key, _)| key.trim() == name)
                .map(|(_, value)| value.trim().trim_matches(['"', '\'']).to_string())
                .filter(|value| !value.is_empty())
        };
        Credentials {
            site: value("JIRA_SITE"),
            email: value("JIRA_EMAIL"),
            token: value("JIRA_TOKEN"),
        }
    }

    fn or(self, fallback: Credentials) -> Credentials {
        Credentials {
            site: self.site.or(fallback.site),
            email: self.email.or(fallback.email),
            token: self.token.or(fallback.token),
        }
    }
}

#[derive(Debug)]
pub enum Fail {
    NoLogin(String),
    Refused(String),
    Failed { status: Option<u16>, line: String },
}

impl fmt::Display for Fail {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Fail::NoLogin(line) | Fail::Refused(line) | Fail::Failed { line, .. } => {
                out.write_str(line)
            }
        }
    }
}

pub struct Jira {
    site: String,
    login: Login,
    http: Client,
}

impl Jira {
    pub fn open(config: &Config) -> Result<Jira, Fail> {
        let env_creds = Credentials::from_env();
        if env_creds.email.is_some() && env_creds.token.is_some() {
            return Self::open_from(env_creds, config);
        }
        let file = home().join(".config/ticketboard/jira.env");
        let file_creds = Credentials::from_file(&file)?;
        Self::open_from(env_creds.or(file_creds), config)
    }

    pub fn open_with_file(env_file: &Path, config: &Config) -> Result<Jira, Fail> {
        Self::open_from(Credentials::from_file(env_file)?, config)
    }

    fn open_from(saved: Credentials, config: &Config) -> Result<Jira, Fail> {
        let site = saved.site.unwrap_or_else(|| config.jira_site.clone());
        match (saved.email, saved.token) {
            (Some(email), Some(token)) if !site.is_empty() => {
                Self::with(&site, Login { email, token })
            }
            _ => Err(Fail::NoLogin(NO_LOGIN.into())),
        }
    }

    pub fn with(site: &str, login: Login) -> Result<Jira, Fail> {
        let site = site.trim().trim_end_matches('/').to_string();
        let allowed = site.starts_with("https://")
            || site.starts_with("http://127.0.0.1")
            || site.starts_with("http://localhost");
        if !allowed {
            return Err(Fail::NoLogin(NON_HTTPS.into()));
        }
        let http = Client::builder()
            .timeout(LONG)
            .build()
            .map_err(|why| Fail::Failed {
                status: None,
                line: format!("the Jira client did not start: {why}"),
            })?;
        Ok(Jira { site, login, http })
    }

    pub fn site(&self) -> &str {
        &self.site
    }

    fn asking(&self, request: RequestBuilder, accept: &str) -> RequestBuilder {
        request
            .basic_auth(&self.login.email, Some(&self.login.token))
            .header("Accept", accept)
    }

    fn answer(&self, request: RequestBuilder, limit: Duration) -> Result<Vec<u8>, Fail> {
        let sent = request.timeout(limit).send().map_err(|why| Fail::Failed {
            status: None,
            line: format!("no answer from {}: {}", self.site, short(&why.to_string())),
        })?;
        let code = sent.status().as_u16();
        let body = sent.bytes().map_err(|why| Fail::Failed {
            status: Some(code),
            line: format!(
                "the answer from {} was cut off: {}",
                self.site,
                short(&why.to_string())
            ),
        })?;
        let body = body.to_vec();
        if (200..300).contains(&code) {
            return Ok(body);
        }
        let mut line = format!("HTTP {code}");
        let detail = detail_of(&body);
        if !detail.is_empty() {
            line = format!("{line}: {detail}");
        }
        Err(if code == 401 || code == 403 {
            Fail::Refused(format!("Jira refused the login ({line}): {LOGIN_HINT}"))
        } else {
            Fail::Failed {
                status: Some(code),
                line,
            }
        })
    }

    fn json_of(body: &[u8]) -> Result<Value, Fail> {
        if body.is_empty() {
            return Ok(Value::Null);
        }
        serde_json::from_slice(body).map_err(|_| Fail::Failed {
            status: None,
            line: "its answer is not JSON".into(),
        })
    }

    pub fn get(&self, path: &str) -> Result<Value, Fail> {
        let request = self.asking(
            self.http.get(format!("{}{path}", self.site)),
            "application/json",
        );
        Self::json_of(&self.answer(request, TIMEOUT)?)
    }

    pub fn text(&self, path: &str, accept: &str) -> Result<String, Fail> {
        let request = self.asking(self.http.get(format!("{}{path}", self.site)), accept);
        let body = self.answer(request, LONG)?;
        Ok(String::from_utf8_lossy(&body).into_owned())
    }

    pub fn search(&self, body: &Value) -> Result<Value, Fail> {
        let request = self
            .asking(
                self.http
                    .post(format!("{}/rest/api/3/search/jql", self.site)),
                "application/json",
            )
            .json(body);
        Self::json_of(&self.answer(request, TIMEOUT)?)
    }
}

fn short(text: &str) -> String {
    text.chars().take(120).collect()
}

fn detail_of(body: &[u8]) -> String {
    let Ok(said) = serde_json::from_slice::<Value>(body) else {
        return String::new();
    };
    let mut found: Vec<String> = said["errorMessages"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|one| one.as_str().map(String::from))
        .collect();
    if let Some(errors) = said["errors"].as_object() {
        found.extend(
            errors
                .iter()
                .map(|(name, why)| format!("{name}: {}", why.as_str().unwrap_or(""))),
        );
    }
    found.join("; ").chars().take(300).collect()
}

#[cfg(test)]
#[path = "tests/jiraapi.rs"]
mod tests;
