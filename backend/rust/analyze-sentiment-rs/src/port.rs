//! The Rust port of `utils/engine-vitals.js`.
//!
//! Replace each `unimplemented!` with the port of the source function. Return `Err` where
//! the source throws or raises: the caller gets an error there too. After changing a
//! signature, run `rust-anything refresh` to regenerate the bindings. `rust-anything diff` checks
//! behavior against what the source recorded.

#![forbid(unsafe_code)]

const KILL_PATTERNS: [&str; 7] = [
    "stop",
    "unsubscribe",
    "remove me",
    "wrong person",
    "don't contact",
    "cease",
    "not interested",
];

const INTEREST_WEIGHTS: [(&str, i32); 12] = [
    ("interested", 5),
    ("demo", 4),
    ("meeting", 4),
    ("call", 3),
    ("zoom", 3),
    ("talk", 2),
    ("available", 3),
    ("send", 1),
    ("tell me", 1),
    ("price", 2),
    ("cost", 2),
    ("calendar", 4),
];

const AUTO_REPLY_PATTERNS: [&str; 5] = [
    "out of office",
    "automatic reply",
    "will be back on",
    "vacation",
    "sick leave",
];

/// Port of `analyzeSentiment` (`utils/engine-vitals.js:47`).
pub fn analyze_sentiment(text: String) -> Result<String, String> {
    if text.is_empty() {
        return Ok("neutral".to_string());
    }

    let low_text = text.to_lowercase();

    if KILL_PATTERNS
        .iter()
        .any(|pattern| low_text.contains(pattern))
    {
        return Ok("opt_out".to_string());
    }

    let interest_score: i32 = INTEREST_WEIGHTS
        .iter()
        .filter(|(keyword, _)| low_text.contains(keyword))
        .map(|(_, weight)| weight)
        .sum();

    if interest_score >= 5 {
        return Ok("interested".to_string());
    }

    if AUTO_REPLY_PATTERNS
        .iter()
        .any(|pattern| low_text.contains(pattern))
    {
        return Ok("ooo".to_string());
    }

    Ok("neutral".to_string())
}

#[cfg(test)]
mod tests {
    use super::analyze_sentiment;

    fn classify(text: &str) -> String {
        analyze_sentiment(text.to_string()).expect("analyze_sentiment never fails")
    }

    #[test]
    fn empty_text_is_neutral() {
        assert_eq!(classify(""), "neutral");
    }

    #[test]
    fn opt_out_wins_before_interest() {
        assert_eq!(
            classify("Please unsubscribe me. I am interested in a demo but stop emailing."),
            "opt_out"
        );
        assert_eq!(classify("do NOT contact me"), "neutral");
        assert_eq!(classify("Don't contact me again."), "opt_out");
    }

    #[test]
    fn interest_needs_five_weighted_points() {
        assert_eq!(classify("Send me pricing."), "neutral");
        assert_eq!(classify("Send me a note."), "neutral");
        assert_eq!(classify("Can we schedule a demo?"), "neutral");
        assert_eq!(
            classify("Interested, send a calendar invite."),
            "interested"
        );
    }

    #[test]
    fn out_of_office_is_detected_after_interest() {
        assert_eq!(
            classify("Automatic reply: I am on vacation until Monday."),
            "ooo"
        );
        assert_eq!(classify("I am out of office this week."), "ooo");
        assert_eq!(classify("Back on sick leave."), "ooo");
    }

    #[test]
    fn matching_uses_lowercase_of_the_full_text() {
        assert_eq!(classify("STOP"), "opt_out");
        assert_eq!(classify("DEMO and MEETING"), "interested");
        assert_eq!(classify("\u{212A}een to talk?"), "neutral");
        assert_eq!(classify("İnterested in a demo?"), "neutral");
    }
}
