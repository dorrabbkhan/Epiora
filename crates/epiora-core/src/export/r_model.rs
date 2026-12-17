//! `r_model` — REGRESS/LOGISTIC R script bodies (v1.2 Task 8).
//! The generated R follows the fixture oracle's owner-approved term
//! coding: parentheses force categorical, text/logical terms are
//! categorical, reference levels are the first ordered non-missing
//! values, and interactions expand first-factor-slowest. It then
//! prints every registry leaf through the shared `epi_walk` prelude.
//!
//! The plan's written interface omitted the procedure kind even
//! though `ModelSpec` is shared by both commands. The exported
//! signature therefore carries `ModelKind` explicitly; `export_r` is
//! the only production caller and supplies the receipt's procedure.
//! This interface deviation is recorded in `docs/decisions.md`.

use super::r_emit::{lit_num, lit_str};
use crate::model::{ModelSpec, Term};

/// Which model procedure a script reproduces.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ModelKind {
    /// Linear regression (`lm`).
    Regress,
    /// Unconditional logistic regression (`glm`, binomial logit).
    Logistic,
}

fn dataset_var(name: &str) -> String {
    if name.starts_with('(') && name.ends_with(')') && name.len() > 2 {
        name[1..name.len() - 1].to_string()
    } else {
        name.to_string()
    }
}

fn term_vars(term: &Term, out: &mut Vec<String>) {
    match term {
        Term::Var(name) => out.push(dataset_var(name)),
        Term::Level { var, .. } => out.push(var.clone()),
        Term::Interaction(parts) => {
            for part in parts {
                term_vars(part, out);
            }
        }
    }
}

/// The dependent, predictor and weight variables the script reads,
/// in first-use order with duplicates removed. `pub(crate)` for the
/// `export_r` DATASETS emitter.
pub(crate) fn variables(spec: &ModelSpec) -> Vec<String> {
    let mut out = vec![spec.dependent.clone()];
    for term in &spec.terms {
        term_vars(term, &mut out);
    }
    if let Some(weight) = &spec.weight {
        out.push(weight.clone());
    }
    let mut seen = std::collections::BTreeSet::new();
    out.into_iter()
        .filter(|name| seen.insert(name.clone()))
        .collect()
}

fn term_text(term: &Term) -> String {
    match term {
        Term::Var(name) => name.clone(),
        Term::Level { var, level } => format!("{var}={level}"),
        Term::Interaction(parts) => parts.iter().map(term_text).collect::<Vec<_>>().join("*"),
    }
}

fn level_terms(term: &Term, out: &mut Vec<(String, String, String)>) {
    match term {
        Term::Var(_) => {}
        Term::Level { var, level } => out.push((var.clone(), level.clone(), term_text(term))),
        Term::Interaction(parts) => {
            for part in parts {
                level_terms(part, out);
            }
        }
    }
}

const MODEL_HELPERS: &str = r##"stop_if <- function(cond, msg) { if (isTRUE(cond)) stop(msg, call. = FALSE); invisible(!cond) }
base_info <- function(text, types) {
  forced <- grepl("^\\(.+\\)$", text)
  var <- if (forced) substring(text, 2, nchar(text) - 1) else text
  stop_if(!var %in% names(types), paste("unknown model variable", var))
  list(var = var, categorical = forced || types[[var]] %in% c("text", "boolean"))
}
parse_spec_terms <- function(terms, types) {
  lapply(terms, function(term) {
    bases <- strsplit(term, "\\*")[[1]]
    infos <- lapply(bases, base_info, types)
    list(text = term, vars = vapply(infos, `[[`, "", "var"), infos = infos)
  })
}
ryu_string <- function(x) {
  if (x == 0) return(if (1 / x == -Inf) "-0.0" else "0.0")
  negative <- x < 0; ax <- abs(x); sci <- ""
  for (d in seq_len(17)) {
    sci <- sprintf(paste0("%.", d - 1L, "e"), ax)
    if (as.numeric(sci) == ax) break
  }
  parts <- strsplit(sci, "e", fixed = TRUE)[[1]]
  mantissa <- sub("(\\.\\d*?)0+$", "\\1", parts[1]); mantissa <- sub("\\.$", "", mantissa)
  exponent <- as.integer(parts[2]); digits <- gsub(".", "", mantissa, fixed = TRUE)
  if (exponent >= -5 && exponent < 16) {
    if (exponent >= 0) {
      out <- if (nchar(digits) <= exponent + 1L) {
        paste0(digits, paste(rep("0", exponent + 1L - nchar(digits)), collapse = ""))
      } else {
        paste0(substr(digits, 1L, exponent + 1L), ".", substr(digits, exponent + 2L, nchar(digits)))
      }
    } else {
      out <- paste0("0.", paste(rep("0", -exponent - 1L), collapse = ""), digits)
    }
    if (!grepl(".", out, fixed = TRUE)) out <- paste0(out, ".0")
  } else {
    mant <- substr(digits, 1L, 1L)
    if (nchar(digits) > 1L) mant <- paste0(mant, ".", substr(digits, 2L, nchar(digits)))
    out <- paste0(mant, "e", exponent)
  }
  if (negative) paste0("-", out) else out
}
clock_string <- function(t) sprintf("%02d:%02d:%02d", t %/% 3600, (t %% 3600) %/% 60, t %% 60)
date_string <- function(v) { lt <- as.POSIXlt(v); sprintf("%04d-%02d-%02d", lt$year + 1900, lt$mon + 1, lt$mday) }
datetime_string <- function(t) paste(date_string(as.Date(t %/% 86400, origin = "1970-01-01")), clock_string(t %% 86400))
level_string <- function(v, type) {
  if (type == "boolean") return(if (isTRUE(as.logical(v))) "TRUE" else "FALSE")
  if (type == "integer") return(format(as.integer(v), scientific = FALSE))
  if (type == "date") return(date_string(v))
  if (type == "time") return(clock_string(v))
  if (type == "date_time") return(datetime_string(v))
  if (is.numeric(v)) return(ryu_string(v))
  as.character(v)
}
base_columns <- function(info, d, types) {
  x <- d[[info$var]]
  if (!info$categorical) return(list(list(name = info$var, values = as.numeric(x))))
  vals <- x[!is.na(x)]; type <- types[[info$var]]
  lev <- if (type == "text") sort(unique(vals), method = "radix") else sort(unique(vals))
  labels <- vapply(lev, level_string, "", type)
  lapply(seq_along(lev[-1]), function(j) {
    level <- lev[j + 1L]
    list(name = paste0(info$var, "=", labels[j + 1L]), values = as.numeric(x == level))
  })
}
cartesian_term_product <- function(pieces) {
  out <- pieces[[1]]
  for (piece in pieces[-1]) {
    base <- out; out <- list()
    for (a in base) for (b in piece) {
      out[[length(out) + 1L]] <- list(name = paste(a$name, b$name, sep = "*"), values = a$values * b$values)
    }
  }
  out
}
canonical_term <- function(term, df, types) cartesian_term_product(lapply(term$infos, function(info) base_columns(info, df, types)))
weight_var <- function(spec) if (isTRUE(is.na(spec$weight))) NULL else spec$weight
prepare_model <- function(data, spec) {
  terms <- parse_spec_terms(spec$terms, data$types)
  vars <- unique(c(spec$dependent, unlist(lapply(terms, function(t) t$vars)), weight_var(spec)))
  keep <- stats::complete.cases(data$df[, vars, drop = FALSE])
  d <- data$df[keep, , drop = FALSE]
  cols <- list()
  for (term in terms) for (col in canonical_term(term, d, data$types)) cols[[length(cols) + 1L]] <- col
  canon <- vapply(cols, function(col) col$name, "")
  safe <- if (length(cols) == 0) character() else paste0("epi_x", seq_along(cols))
  model_df <- data.frame(epi_y = as.numeric(d[[spec$dependent]]))
  for (j in seq_along(cols)) model_df[[safe[j]]] <- cols[[j]]$values
  rhs <- paste(safe, collapse = " + "); has_cols <- length(cols) > 0
  if (!has_cols) rhs <- if (isTRUE(spec$intercept)) "1" else "0"
  form <- paste("epi_y ~", if (!isTRUE(spec$intercept) && has_cols) "0 + " else "", rhs)
  xmat <- as.matrix(model_df[, safe, drop = FALSE])
  if (isTRUE(spec$intercept)) xmat <- cbind(`(Intercept)` = rep(1, nrow(model_df)), xmat)
  q <- qr(xmat, tol = 1e-7)
  weight <- weight_var(spec); weights <- if (is.null(weight)) NULL else as.numeric(d[[weight]])
  list(df = model_df, terms = canon, safe = safe, formula = form, xmat = xmat, rank = q$rank,
       pivot = q$pivot, n_used = nrow(model_df), intercept = isTRUE(spec$intercept), spec = spec,
       weights = weights)
}
term_names <- function(prep) c(if (prep$intercept) "(intercept)" else character(), prep$terms)
term_map <- function(prep) {
  out <- vector("list", length(prep$terms) + as.integer(prep$intercept)); pos <- 1L
  if (prep$intercept) { out[[1]] <- list(canonical = "(intercept)", r = "(Intercept)"); pos <- 2L }
  for (j in seq_along(prep$terms)) out[[pos + j - 1L]] <- list(canonical = prep$terms[[j]], r = prep$safe[[j]])
  canonical <- vapply(out, function(m) m$canonical, "")
  stop_if(!identical(canonical, term_names(prep)), "canonical term order mismatch")
  out
}
assert_term_map <- function(map, fit) {
  r_coef_names <- if (length(coef(fit)) == 0) character() else names(coef(fit)); stop_if(!identical(vapply(map, function(m) m$r, ""), r_coef_names), "R coefficient labels differ from the canonical map"); invisible(TRUE)
}
coef_extract <- function(fit, map, conf, wald = FALSE) {
  assert_term_map(map, fit)
  cf <- coef(fit); co <- coef(summary(fit))
  ci <- if (wald) confint.default(fit, level = conf) else confint(fit, level = conf)
  lapply(map, function(m) {
    pos <- match(m$r, names(cf))
    stop_if(is.na(pos), paste("coefficient label missing from fit:", m$r))
    if (is.na(cf[pos])) return(list(aliased = TRUE))
    k <- match(m$r, rownames(co))
    stop_if(is.na(k), paste("coefficient label missing from summary:", m$r))
    list(estimate = co[k, "Estimate"], se = co[k, ncol(co) - 2], stat = co[k, ncol(co) - 1],
         p = co[k, ncol(co)], lower = ci[m$r, 1], upper = ci[m$r, 2])
  })
}
epi_leaf <- function(value) list(value = value, class = "model")
epi_scalar <- function(x) if (length(x) == 0 || !is.finite(x)) NA_real_ else unname(as.numeric(x))
"##;

const REGRESS_BODY: &str = r##"prep <- prepare_model(data, spec)
map <- term_map(prep)
if (prep$n_used > prep$rank) {
  args <- list(formula = as.formula(prep$formula), data = prep$df, na.action = na.omit)
  if (!is.null(prep$weights)) args$weights <- prep$weights
  fit <- do.call(lm, args)
  names <- term_names(prep); extracted <- coef_extract(fit, map, spec$conf)
  result <- list(coef = list(), se = list(), t = list(), p = list(), ci_lower = list(), ci_upper = list())
  for (j in seq_along(names)) {
    term <- names[j]; ex <- extracted[[j]]
    vals <- if (isTRUE(ex$aliased)) rep(list(NA_real_), 6) else
      list(ex$estimate, ex$se, ex$stat, ex$p, ex$lower, ex$upper)
    families <- c("coef", "se", "t", "p", "ci_lower", "ci_upper")
    for (k in seq_along(families)) result[[families[k]]][[term]] <- epi_leaf(epi_scalar(vals[[k]]))
  }
  s <- summary(fit); yv <- model.response(model.frame(fit))
  wu <- weights(fit); if (is.null(wu)) wu <- rep(1, length(yv))
  intercept <- "(Intercept)" %in% names(coef(fit))
  centre <- if (intercept) weighted.mean(yv, wu) else 0
  total_ss <- sum(wu * (yv - centre)^2); total_df <- nobs(fit) - as.integer(intercept)
  resid_ss <- deviance(fit); resid_df <- df.residual(fit)
  reg_df <- total_df - resid_df; reg_ss <- total_ss - resid_ss
  fstat <- if (is.null(s$fstatistic)) NA_real_ else s$fstatistic[["value"]]
  fp <- if (is.null(s$fstatistic)) NA_real_ else pf(fstat, s$fstatistic[["numdf"]], s$fstatistic[["dendf"]], lower.tail = FALSE)
  row <- function(df, ss) list(df = epi_leaf(epi_scalar(df)), ss = epi_leaf(epi_scalar(ss)), ms = epi_leaf(epi_scalar(ss / df)))
  result$r_squared <- epi_leaf(epi_scalar(s$r.squared))
  result$anova <- list(regression = row(reg_df, reg_ss), residual = row(resid_df, resid_ss), total = row(total_df, total_ss))
  result$f <- epi_leaf(epi_scalar(fstat)); result$f_p <- epi_leaf(epi_scalar(fp))
  epi_walk(result)
}
"##;

const LOGISTIC_HELPERS: &str = r##"epiora_irls <- function(xmat, yv) {
  beta <- numeric(ncol(xmat)); intercept_col <- match("(Intercept)", colnames(xmat))
  events <- sum(yv == 1); non_events <- sum(yv == 0)
  if (!is.na(intercept_col) && events > 0 && non_events > 0) beta[intercept_col] <- log(events / non_events)
  loglik <- function(b) { eta <- drop(xmat %*% b); sum(yv * eta - (pmax(eta, 0) + log1p(exp(-abs(eta))))) }
  ll_old <- loglik(beta)
  if (ncol(xmat) == 0) return(list(status = "converged", iterations = 1, beta = beta, loglik = ll_old))
  for (iter in seq_len(15)) {
    p <- drop(plogis(xmat %*% beta)); u <- drop(crossprod(xmat, yv - p))
    info <- crossprod(xmat, xmat * p * (1 - p))
    beta_new <- beta + drop(solve(info, u)); ll_new <- loglik(beta_new)
    p_new <- drop(plogis(xmat %*% beta_new))
    if (any(p_new <= 1e-8 | p_new >= 1 - 1e-8) || max(abs(beta_new - beta)) > 100) return(list(status = "separation", iterations = iter, beta = beta_new, loglik = ll_new))
    if (0 <= ll_new - ll_old && ll_new - ll_old < 1e-5) return(list(status = "converged", iterations = iter, beta = beta_new, loglik = ll_new))
    beta <- beta_new; ll_old <- ll_new
  }
  list(status = "not_converged", iterations = 15, beta = beta, loglik = ll_old)
}
recode_logistic_outcome <- function(y, type) {
  if (type == "boolean") return(as.integer(y))
  u <- sort(unique(y[!is.na(y)]))
  if (all(u %in% c(0, 1))) return(as.integer(y))
  if (all(u %in% c(1, 2))) return(ifelse(y == 1, 1L, 0L))
  stop(paste("unsupported logistic outcome levels:", paste(u, collapse = ",")))
}
"##;

const LOGISTIC_BODY: &str = r##"prep <- prepare_model(data, spec)
prep$df$epi_y <- recode_logistic_outcome(prep$df$epi_y, data$types[[spec$dependent]])
map <- term_map(prep)
events <- sum(prep$df$epi_y == 1); non_events <- prep$n_used - events
too_few <- events == 0 || non_events == 0 || prep$n_used <= prep$rank
if (!too_few) {
  fit <- glm(as.formula(prep$formula), data = prep$df, family = binomial(link = "logit"), na.action = na.omit)
  estimable_cols <- sort(fit$qr$pivot[seq_len(fit$rank)])
  xmat <- model.matrix(fit)[, estimable_cols, drop = FALSE]
  yv <- model.response(model.frame(fit)); irls <- epiora_irls(xmat, yv)
  if (irls$status != "not_converged") {
    names <- term_names(prep); aliased_pos <- setdiff(seq_along(names), estimable_cols)
    extracted <- if (irls$status == "converged") coef_extract(fit, map, spec$conf, wald = TRUE) else NULL
    result <- list(coef = list(), or = list(), or_ci_lower = list(), or_ci_upper = list(),
                   se = list(), z = list(), p = list())
    for (j in seq_along(names)) {
      term <- names[j]
      undefined <- j %in% aliased_pos || irls$status == "separation"
      vals <- if (undefined) rep(list(NA_real_), 7) else {
        ex <- extracted[[j]]
        list(ex$estimate, exp(ex$estimate), exp(ex$lower), exp(ex$upper), ex$se, ex$stat, ex$p)
      }
      families <- c("coef", "or", "or_ci_lower", "or_ci_upper", "se", "z", "p")
      for (k in seq_along(families)) result[[families[k]]][[term]] <- epi_leaf(epi_scalar(vals[[k]]))
    }
    has_int <- "(Intercept)" %in% names(coef(fit)); n_used <- nobs(fit)
    p0 <- rep(if (has_int) events / n_used else 0.5, n_used)
    null_neg2ll <- -2 * sum(dbinom(yv, size = 1, prob = p0, log = TRUE))
    neg2ll <- -2 * irls$loglik
    u <- colSums(xmat * (yv - p0)); info <- crossprod(xmat, xmat * p0 * (1 - p0))
    score_stat <- if (ncol(xmat) == 0) 0 else drop(crossprod(u, solve(info, u)))
    test_df <- fit$rank - as.integer(has_int)
    result$iterations <- epi_leaf(epi_scalar(irls$iterations))
    result$neg2ll <- epi_leaf(epi_scalar(neg2ll))
    result$lr <- list(stat = epi_leaf(epi_scalar(null_neg2ll - neg2ll)), df = epi_leaf(epi_scalar(test_df)), p = epi_leaf(epi_scalar(pchisq(null_neg2ll - neg2ll, test_df, lower.tail = FALSE))))
    result$score <- list(stat = epi_leaf(epi_scalar(score_stat)), df = epi_leaf(epi_scalar(test_df)), p = epi_leaf(epi_scalar(pchisq(score_stat, test_df, lower.tail = FALSE))))
    result$n_used <- epi_leaf(epi_scalar(n_used))
    epi_walk(result)
  }
}
"##;

/// The model-analysis body of `analysis.R`. The caller has already
/// read `data_csv_name` into `raw` and populated `DS` with the typed
/// columns named by `variables(spec)`; this function builds the model
/// frame, performs the owner-approved coding, fits `lm` or `glm`, and
/// emits every registry leaf with `epi_walk`.
pub fn script(kind: ModelKind, spec: &ModelSpec, data_csv_name: &str) -> String {
    let vars = variables(spec);
    let mut out = String::new();
    out.push_str(&format!(
        "# Model input CSV: {} (read by the export prelude).\n",
        lit_str(data_csv_name)
    ));
    out.push_str("df <- data.frame(");
    out.push_str(
        &vars
            .iter()
            .map(|name| format!("DS[[{}]]$values", lit_str(name)))
            .collect::<Vec<_>>()
            .join(", "),
    );
    out.push_str(", check.names = FALSE)\n");
    out.push_str(&format!(
        "names(df) <- c({})\n",
        vars.iter()
            .map(|v| lit_str(v))
            .collect::<Vec<_>>()
            .join(", ")
    ));
    out.push_str("types <- c(");
    out.push_str(
        &vars
            .iter()
            .map(|name| format!("DS[[{}]]$type", lit_str(name)))
            .collect::<Vec<_>>()
            .join(", "),
    );
    out.push_str(")\n");
    out.push_str(&format!(
        "names(types) <- c({})\n",
        vars.iter()
            .map(|v| lit_str(v))
            .collect::<Vec<_>>()
            .join(", ")
    ));
    let mut levels = Vec::new();
    for term in &spec.terms {
        level_terms(term, &mut levels);
    }
    levels.sort();
    levels.dedup();
    let mut level_setup = String::new();
    for (var, level, column) in levels {
        level_setup.push_str(&format!(
            "df[[{column}]] <- as.numeric(vapply(df[[{var}]], level_string, \"\", types[[{var}]]) == {level})\n",
            column = lit_str(&column),
            var = lit_str(&var),
            level = lit_str(&level)
        ));
        level_setup.push_str(&format!("types[{}] <- \"real\"\n", lit_str(&column)));
    }
    let terms = spec
        .terms
        .iter()
        .map(term_text)
        .map(|term| lit_str(&term))
        .collect::<Vec<_>>()
        .join(", ");
    let weight = spec.weight.as_deref().map_or("NA".to_string(), lit_str);
    out.push_str(&format!(
        "spec <- list(dependent = {}, terms = list({}), weight = {}, intercept = {}, conf = {})\n",
        lit_str(&spec.dependent),
        terms,
        weight,
        if spec.intercept { "TRUE" } else { "FALSE" },
        lit_num(spec.conf)
    ));
    out.push_str(MODEL_HELPERS);
    if kind == ModelKind::Logistic {
        out.push_str(LOGISTIC_HELPERS);
    }
    out.push_str(&level_setup);
    out.push_str("data <- list(df = df, types = types)\n");
    out.push_str(match kind {
        ModelKind::Regress => REGRESS_BODY,
        ModelKind::Logistic => LOGISTIC_BODY,
    });
    out
}
