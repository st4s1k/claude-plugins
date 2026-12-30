use super::*;
use crate::fake::config;
use crate::temp::Temp;
use std::fs;
use std::path::PathBuf;

fn env_file(temp: &Temp, name: &str, body: &str) -> PathBuf {
    let path = temp.0.join(name);
    fs::write(&path, body).expect("write env file");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).expect("chmod 600");
    }
    path
}

#[test]
fn missing_or_incomplete_credentials_return_no_login_in_one_line() {
    let temp = Temp::new();
    let missing = temp.0.join("missing.env");
    let empty = env_file(&temp, "empty.env", "# comment only\n");
    let partial = env_file(&temp, "partial.env", "JIRA_EMAIL=me@example.com\n");

    for file in [&missing, &empty, &partial] {
        for site in ["", "https://jira.example"] {
            let Err(Fail::NoLogin(line)) = Jira::open_with_file(file, &config(site)) else {
                panic!("expected no login for missing/incomplete credentials");
            };
            assert_eq!(line, NO_LOGIN);
            assert!(!line.contains('\n'));
        }
    }
}

#[test]
fn site_comes_from_credentials_else_config() {
    let temp = Temp::new();
    let with_site = env_file(
        &temp,
        "with-site.env",
        "export JIRA_SITE=\"https://one.example/\"\nJIRA_EMAIL=me@example.com\nJIRA_TOKEN=t\n",
    );
    let jira = Jira::open_with_file(&with_site, &config("https://two.example")).expect("a login");
    assert_eq!(jira.site(), "https://one.example");

    let empty_site = env_file(
        &temp,
        "no-site.env",
        "JIRA_SITE=\nJIRA_EMAIL=me@example.com\nJIRA_TOKEN=t\n",
    );
    let jira = Jira::open_with_file(&empty_site, &config("https://two.example/")).expect("a login");
    assert_eq!(jira.site(), "https://two.example");
    assert!(matches!(
        Jira::open_with_file(&empty_site, &config("")),
        Err(Fail::NoLogin(_))
    ));
}

#[test]
fn non_https_remote_site_is_refused() {
    let temp = Temp::new();
    let http_site = env_file(
        &temp,
        "http.env",
        "JIRA_SITE=http://jira.example\nJIRA_EMAIL=me@example.com\nJIRA_TOKEN=t\n",
    );
    let Err(Fail::NoLogin(line)) = Jira::open_with_file(&http_site, &config("")) else {
        panic!("expected non-HTTPS site to be refused");
    };
    assert_eq!(line, NON_HTTPS);

    let local = env_file(
        &temp,
        "local.env",
        "JIRA_SITE=http://127.0.0.1:8080\nJIRA_EMAIL=me@example.com\nJIRA_TOKEN=t\n",
    );
    assert!(Jira::open_with_file(&local, &config("")).is_ok());
}

#[cfg(unix)]
#[test]
fn group_or_world_readable_env_file_is_refused() {
    use std::os::unix::fs::PermissionsExt;
    let temp = Temp::new();
    let path = temp.0.join("open.env");
    fs::write(
        &path,
        "JIRA_SITE=https://one.example\nJIRA_EMAIL=me@example.com\nJIRA_TOKEN=t\n",
    )
    .expect("write");
    fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).expect("chmod 644");
    let Err(Fail::NoLogin(line)) = Jira::open_with_file(&path, &config("")) else {
        panic!("expected world-readable jira.env to be refused");
    };
    assert_eq!(line, OPEN_PERMS);
}
