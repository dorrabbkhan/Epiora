//! REGRESS/LOGISTIC statement parsing (v1.2 spec §5,
//! `docs/methods/regression.md`): `dependent = term-list` plus the
//! v1.2 option grammar. Options the method contract excludes still
//! parse far enough to produce `Statement::ModelUnsupported` with the
//! option name — never a silent drop and never a numeric guess.

use super::{Parser, StmtOut, Tok};
use crate::pgm::ast::Statement;
use crate::pgm::lexer::Lexed;
use crate::LangError;
use epiora_core::model::{ModelSpec, Term};

const OPTION_WORDS: &[&str] = &[
    "WEIGHTVAR",
    "MATCHVAR",
    "LINKFUNCTION",
    "OUTTABLE",
    "PVALUE",
    "TITLETEXT",
];

fn unsupported(
    p: &Parser,
    i: usize,
    toks: &[Lexed],
    command: &str,
    option: &str,
    target_version: Option<String>,
) -> StmtOut {
    StmtOut {
        statements: vec![p.spanned(
            toks,
            Statement::ModelUnsupported {
                command: command.to_string(),
                option: option.to_string(),
                target_version,
                text: p.raw(i).trim().to_string(),
            },
        )],
        next: i + 1,
    }
}

fn malformed(p: &Parser, i: usize) -> StmtOut {
    p.unsup(i, i + 1)
}

/// One term factor: `name` or `(name)`. Parentheses are retained in
/// the `Term::Var` spelling because the design builder reads them as
/// the explicit-categorical marker.
fn factor(p: &Parser, toks: &[Lexed], j: usize) -> Option<(Term, usize)> {
    if matches!(toks.get(j).map(|t| &t.tok), Some(Tok::LParen)) {
        let (name, end) = p.qid(toks, j + 1)?;
        if !matches!(toks.get(end).map(|t| &t.tok), Some(Tok::RParen)) {
            return None;
        }
        return Some((Term::Var(format!("({name})")), end + 1));
    }
    let (name, end) = p.qid(toks, j)?;
    Some((Term::Var(name), end))
}

/// Whether `j` starts the option tail. The option words are grammar
/// keywords here; a variable of the same spelling needs brackets in
/// source but reaches the lexer as the same identifier, so the keyword
/// reading wins just as it does in the other procedure grammars.
fn option_start(p: &Parser, toks: &[Lexed], j: usize) -> bool {
    if p.kw(toks, j, "NOINTERCEPT") {
        return true;
    }
    let Some(word) = p.word(toks, j) else {
        return false;
    };
    OPTION_WORDS.contains(&word.as_str())
}

fn term_list(p: &Parser, toks: &[Lexed], mut j: usize) -> Option<(Vec<Term>, usize)> {
    let mut terms = Vec::new();
    while j < toks.len() && !option_start(p, toks, j) {
        let Some((first, end)) = factor(p, toks, j) else {
            break;
        };
        let mut factors = vec![first];
        j = end;
        while matches!(toks.get(j).map(|t| &t.tok), Some(Tok::Star)) {
            let (next, end) = factor(p, toks, j + 1)?;
            factors.push(next);
            j = end;
        }
        terms.push(if factors.len() == 1 {
            factors.remove(0)
        } else {
            Term::Interaction(factors)
        });
    }
    (!terms.is_empty()).then_some((terms, j))
}

fn number_at(toks: &[Lexed], j: usize) -> Option<(f64, usize)> {
    match toks.get(j).map(|t| &t.tok) {
        Some(Tok::Int(v)) => Some((*v as f64, j + 1)),
        Some(Tok::Real(v)) => Some((*v, j + 1)),
        _ => None,
    }
}

/// `REGRESS y = terms [options]` / `LOGISTIC y = terms [options]`.
/// `PVALUE` normalizes `95%` and `0.95` to confidence level `0.95`;
/// range validation stays the engine's typed-error job.
pub(crate) fn regression(
    p: &Parser,
    i: usize,
    toks: &[Lexed],
    head: &str,
) -> Result<StmtOut, LangError> {
    let Some((dependent, eq)) = p.qid(toks, 1) else {
        return Ok(malformed(p, i));
    };
    if !matches!(toks.get(eq).map(|t| &t.tok), Some(Tok::Eq)) {
        return Ok(malformed(p, i));
    }
    let Some((terms, mut j)) = term_list(p, toks, eq + 1) else {
        return Ok(malformed(p, i));
    };

    let mut weight = None;
    let mut intercept = true;
    let mut conf = 0.95;
    let mut title = None;
    while j < toks.len() {
        if p.kw(toks, j, "NOINTERCEPT") && !matches!(toks.get(j + 1).map(|t| &t.tok), Some(Tok::Eq))
        {
            intercept = false;
            j += 1;
            continue;
        }
        let Some((key, key_end)) = p.qid(toks, j) else {
            return Ok(malformed(p, i));
        };
        if !matches!(toks.get(key_end).map(|t| &t.tok), Some(Tok::Eq)) {
            return Ok(malformed(p, i));
        }
        let key_upper = key.to_ascii_uppercase();
        let value_at = key_end + 1;
        match key_upper.as_str() {
            "WEIGHTVAR" => {
                let Some((name, end)) = p.qid(toks, value_at) else {
                    return Ok(malformed(p, i));
                };
                if head.eq_ignore_ascii_case("LOGISTIC") {
                    return Ok(unsupported(p, i, toks, head, "WEIGHTVAR", None));
                }
                weight = Some(name);
                j = end;
            }
            "MATCHVAR" => {
                if p.qid(toks, value_at).is_none() {
                    return Ok(malformed(p, i));
                }
                return Ok(unsupported(
                    p,
                    i,
                    toks,
                    head,
                    "MATCHVAR",
                    Some("1.5".to_string()),
                ));
            }
            "LINKFUNCTION" => {
                let Some((value, _)) = p.qid(toks, value_at) else {
                    return Ok(malformed(p, i));
                };
                if !value.eq_ignore_ascii_case("LOG") {
                    return Ok(malformed(p, i));
                }
                return Ok(unsupported(p, i, toks, head, "LINKFUNCTION", None));
            }
            "OUTTABLE" => {
                if value_at >= toks.len() {
                    return Ok(malformed(p, i));
                }
                return Ok(unsupported(p, i, toks, head, "OUTTABLE", None));
            }
            "PVALUE" => {
                let Some((mut level, mut end)) = number_at(toks, value_at) else {
                    return Ok(malformed(p, i));
                };
                if matches!(toks.get(end).map(|t| &t.tok), Some(Tok::Percent)) {
                    level /= 100.0;
                    end += 1;
                }
                conf = level;
                j = end;
            }
            "TITLETEXT" => {
                let Some(Tok::Str(text)) = toks.get(value_at).map(|t| &t.tok) else {
                    return Ok(malformed(p, i));
                };
                title = Some(text.clone());
                j = value_at + 1;
            }
            _ => return Ok(malformed(p, i)),
        }
    }

    let spec = ModelSpec {
        dependent,
        terms,
        weight,
        intercept,
        conf,
    };
    let node = if head.eq_ignore_ascii_case("REGRESS") {
        Statement::Regress { spec, title }
    } else {
        Statement::Logistic { spec, title }
    };
    Ok(StmtOut {
        statements: vec![p.spanned(toks, node)],
        next: i + 1,
    })
}
