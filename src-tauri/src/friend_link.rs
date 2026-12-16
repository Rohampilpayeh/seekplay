//! Shareable friend links.
//!
//! A friend link points at the public `/connect` page and carries the peer ID in
//! its query string. The page can be opened in any browser, and the same link can
//! be pasted straight into SeekPlay's add-friend field. Nothing is registered on
//! a server: the ID is the only thing the link contains.

/// Public page that explains how to add the person who shared the link.
pub const FRIEND_LINK_BASE: &str = "https://seekplay.nxxgfwcycvvioyn07.workers.dev/connect";

/// Build the link someone can send to a friend.
pub fn link_for(peer_id: &str) -> String {
    format!("{FRIEND_LINK_BASE}?peer={}", urlencoding::encode(peer_id))
}

/// Find a peer ID in pasted text.
///
/// Accepts a bare ID, a `seekplay://friend/...` link and the public `/connect`
/// link, in any casing and surrounded by other text. Names are deliberately not
/// handled here; they need the local peer list to be resolved.
pub fn extract_peer_id(input: &str) -> Option<String> {
    let lower = input.to_ascii_lowercase();
    let mut search_from = 0;
    while let Some(offset) = lower[search_from..].find("peer_") {
        let at = search_from + offset;
        let rest = &lower[at + "peer_".len()..];
        let suffix: String = rest
            .chars()
            .take_while(|value| value.is_ascii_alphanumeric())
            .collect();
        if suffix.len() >= 8 {
            return Some(format!("peer_{suffix}"));
        }
        search_from = at + "peer_".len();
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_and_parses_a_friend_link() {
        let peer = "peer_1a2b3c4d5e6f7a8b";
        let link = link_for(peer);
        assert_eq!(link, format!("{FRIEND_LINK_BASE}?peer={peer}"));
        assert_eq!(extract_peer_id(&link).as_deref(), Some(peer));
    }

    #[test]
    fn parses_raw_ids_and_app_links_in_any_case() {
        let peer = "peer_1a2b3c4d5e6f7a8b";
        assert_eq!(extract_peer_id(peer).as_deref(), Some(peer));
        assert_eq!(
            extract_peer_id("PEER_1A2B3C4D5E6F7A8B").as_deref(),
            Some(peer)
        );
        assert_eq!(
            extract_peer_id("seekplay://friend/peer_1a2b3c4d5e6f7a8b").as_deref(),
            Some(peer)
        );
        assert_eq!(
            extract_peer_id("Add me: https://example.test/connect?peer=peer_1a2b3c4d5e6f7a8b.")
                .as_deref(),
            Some(peer)
        );
    }

    #[test]
    fn ignores_names_and_short_fragments() {
        assert_eq!(extract_peer_id("Living room PC"), None);
        assert_eq!(extract_peer_id("peer_abc"), None);
        assert_eq!(extract_peer_id("https://example.test/connect"), None);
    }
}
