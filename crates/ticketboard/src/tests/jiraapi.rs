use super::*;
use crate::fake::config;
use crate::temp::Temp;
use std::fs;
use std::path::PathBuf;

fn env_file(temp: &Temp, name: &str, body: &str) -> PathBuf {
    let path = temp.0.join(name);
    fs::write(&path, body).expect("write env file");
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
