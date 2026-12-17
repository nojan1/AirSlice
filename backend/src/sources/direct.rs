//! A link straight to a model file (3MF, STL, OBJ, STEP, sliced 3MF) on any
//! host: a NAS, a file share, Dropbox, Google Drive, a site's file link.

use crate::models::{ResolvedModel, Source};
use anyhow::{anyhow, bail};
use std::path::Path;
use url::Url;

const NOT_A_FILE: &str = "That link doesn't lead to a 3MF, STL, OBJ or STEP file. Use the file's own download link.";
const WEB_PAGE: &str = "That link opens a web page, not a file. Use the file's own download link.";

/// Whether a file name is one AirSlice can open.
pub fn is_model_file(name: &str) -> bool {
    let ext = super::extension(name);
    ext == "gcode.3mf" || super::SLICEABLE.contains(&ext.as_str())
}

/// Share links of file hosts, rewritten to the address that gives the file.
pub fn download_url(url: &Url) -> Url {
    let host = url.host_str().unwrap_or("").to_lowercase();
    if host == "dropbox.com" || host.ends_with(".dropbox.com") {
        let mut out = url.clone();
        let pairs: Vec<(String, String)> =
            url.query_pairs().filter(|(k, _)| k != "dl" && k != "raw").map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
        out.query_pairs_mut().clear().extend_pairs(pairs).append_pair("dl", "1");
        return out;
    }
    if host == "drive.google.com" {
        let segments: Vec<&str> = url.path_segments().map(|s| s.collect()).unwrap_or_default();
        let id = match segments.as_slice() {
            ["file", "d", id, ..] => Some(id.to_string()),
            _ => url.query_pairs().find(|(k, _)| k == "id").map(|(_, v)| v.into_owned()),
        };
        if let Some(id) = id
            && let Ok(mut out) = Url::parse("https://drive.usercontent.google.com/download")
        {
            // confirm=t skips the "can't scan this file for viruses" page of big files.
            out.query_pairs_mut().append_pair("id", &id).append_pair("export", "download").append_pair("confirm", "t");
            return out;
        }
    }
    url.clone()
}

/// The file name in the link's path, when it is a model file.
pub fn name_in_path(url: &Url) -> Option<String> {
    let last = url.path_segments()?.rfind(|s| !s.is_empty())?;
    let name = percent_decode(last);
    is_model_file(&name).then_some(name)
}

/// The file name a `Content-Disposition` header gives (`filename*` first).
pub fn name_in_disposition(header: &str) -> Option<String> {
    let mut plain = None;
    for part in header.split(';').map(str::trim) {
        let Some((key, value)) = part.split_once('=') else { continue };
        match key.trim().to_lowercase().as_str() {
            "filename*" => {
                // RFC 5987: charset'language'percent-encoded
                let encoded = value.trim().trim_matches('"').splitn(3, '\'').nth(2)?;
                return Some(percent_decode(encoded)).filter(|n| !n.is_empty());
            }
            "filename" => plain = Some(value.trim().trim_matches('"').to_string()),
            _ => {}
        }
    }
    plain.filter(|n| !n.is_empty())
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && let Some(b) = s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok())
        {
            out.push(b);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Only the last path part, so a header can't steer the name anywhere.
fn base_name(name: &str) -> String {
    name.rsplit(['/', '\\']).next().unwrap_or(name).to_string()
}

fn is_html(resp: &reqwest::Response) -> bool {
    resp.headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.to_lowercase().starts_with("text/html"))
}

/// A one-file model for the link. The file name comes from the link itself,
/// else from asking the host (the body isn't read then).
pub async fn resolve(client: &reqwest::Client, link: &str) -> anyhow::Result<ResolvedModel> {
    let url = Url::parse(link).map_err(|_| anyhow!("That doesn't look like a valid link."))?;
    let name = match name_in_path(&url) {
        Some(n) => n,
        None => {
            let resp = client.get(download_url(&url)).send().await.map_err(|e| {
                tracing::warn!("file link lookup failed: {e:#}");
                anyhow!("Couldn't reach the file's host.")
            })?;
            if !resp.status().is_success() {
                bail!("The file's host answered HTTP {}.", resp.status().as_u16());
            }
            let from_header = resp
                .headers()
                .get(reqwest::header::CONTENT_DISPOSITION)
                .and_then(|v| v.to_str().ok())
                .and_then(name_in_disposition)
                .map(|n| base_name(&n));
            match from_header {
                Some(n) if is_model_file(&n) => n,
                _ if is_html(&resp) => bail!(WEB_PAGE),
                _ => bail!(NOT_A_FILE),
            }
        }
    };
    let (title, mut file) = super::model_file(&name)?;
    file.id = "link".into();
    Ok(ResolvedModel {
        source: Source::Link,
        model_id: String::new(),
        url: link.to_string(),
        title,
        author: None,
        cover: None,
        files: vec![file],
        preselected_file_id: Some("link".into()),
        notes: vec![],
        internal_id: None,
        details: None,
    })
}

/// Download the link's file. Returns the bytes written.
pub async fn download(client: &reqwest::Client, link: &str, dest: &Path) -> anyhow::Result<u64> {
    let url = Url::parse(link).map_err(|_| anyhow!("That doesn't look like a valid link."))?;
    let resp = client.get(download_url(&url)).send().await.map_err(|e| {
        tracing::warn!("file link download failed: {e:#}");
        anyhow!("Download failed — couldn't reach the file's host.")
    })?;
    if !resp.status().is_success() {
        bail!("download failed: HTTP {}", resp.status());
    }
    if is_html(&resp) {
        bail!(WEB_PAGE);
    }
    super::save_response(resp, dest).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn file_name_from_the_path() {
        assert_eq!(name_in_path(&url("http://nas.local/models/Benchy%20v2.3mf?x=1")).as_deref(), Some("Benchy v2.3mf"));
        assert_eq!(name_in_path(&url("https://a.b/c/part.gcode.3mf")).as_deref(), Some("part.gcode.3mf"));
        assert_eq!(name_in_path(&url("https://a.b/c/CUBE.STL/")).as_deref(), Some("CUBE.STL"));
        assert_eq!(name_in_path(&url("https://a.b/download?id=3")), None);
        assert_eq!(name_in_path(&url("https://a.b/readme.pdf")), None);
    }

    #[test]
    fn file_name_from_the_header() {
        assert_eq!(name_in_disposition("attachment; filename=\"gears.3mf\"").as_deref(), Some("gears.3mf"));
        assert_eq!(
            name_in_disposition("attachment; filename=\"x.3mf\"; filename*=UTF-8''Kl%C3%A4tterv%C3%A4xt.stl").as_deref(),
            Some("Klätterväxt.stl")
        );
        assert_eq!(name_in_disposition("inline"), None);
        assert_eq!(base_name("../../etc/a.stl"), "a.stl");
    }

    #[test]
    fn share_links_become_download_links() {
        assert_eq!(
            download_url(&url("https://www.dropbox.com/scl/fi/abc/cube.stl?rlkey=k&dl=0")).as_str(),
            "https://www.dropbox.com/scl/fi/abc/cube.stl?rlkey=k&dl=1"
        );
        assert_eq!(
            download_url(&url("https://drive.google.com/file/d/1AbC_d/view?usp=sharing")).as_str(),
            "https://drive.usercontent.google.com/download?id=1AbC_d&export=download&confirm=t"
        );
        assert_eq!(
            download_url(&url("https://drive.google.com/uc?export=download&id=XYZ")).as_str(),
            "https://drive.usercontent.google.com/download?id=XYZ&export=download&confirm=t"
        );
        assert_eq!(download_url(&url("http://nas.local/a.3mf")).as_str(), "http://nas.local/a.3mf");
    }
}
