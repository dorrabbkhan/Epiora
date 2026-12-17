//! `r_model_logistic` — the LOGISTIC half of the generated model R script.
//! Split from `r_model.rs` to keep both files under the repository line-count rule;
//! the generated script text is unchanged by this module split.

pub(super) const LOGISTIC_HELPERS: &str = r##"with_warnings <- function(expr) {
  warnings <- character()
  value <- withCallingHandlers(expr, warning = function(w) {
    warnings <<- c(warnings, conditionMessage(w))
    invokeRestart("muffleWarning")
  })
  list(value = value, warnings = warnings)
}
# Epiora's documented IRLS rule (docs/methods/regression.md), not an independent glm oracle: used only for iterations, neg2ll and the LR test.
epiora_irls <- function(xmat, yv) {
  beta <- numeric(ncol(xmat))
  intercept_col <- match("(Intercept)", colnames(xmat))
  events <- sum(yv == 1)
  non_events <- sum(yv == 0)
  if (!is.na(intercept_col) && events > 0 && non_events > 0) {
    beta[intercept_col] <- log(events / non_events)
  }
  loglik <- function(b) {
    eta <- drop(xmat %*% b)
    sum(yv * eta - (pmax(eta, 0) + log1p(exp(-abs(eta)))))
  }
  ll_old <- loglik(beta)
  for (iter in seq_len(15)) {
    p <- drop(plogis(xmat %*% beta))
    u <- drop(crossprod(xmat, yv - p))
    info <- crossprod(xmat, xmat * p * (1 - p))
    beta_new <- beta + drop(solve(info, u))
    ll_new <- loglik(beta_new)
    p_new <- drop(plogis(xmat %*% beta_new))
    if (any(p_new <= 1e-8 | p_new >= 1 - 1e-8) ||
        max(abs(beta_new - beta)) > 100) {
      return(list(status = "separation", iterations = iter, beta = beta_new, loglik = ll_new))
    }
    if (0 <= ll_new - ll_old && ll_new - ll_old < 1e-5) {
      return(list(status = "converged", iterations = iter, beta = beta_new, loglik = ll_new))
    }
    beta <- beta_new
    ll_old <- ll_new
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

pub(super) const LOGISTIC_BODY: &str = r##"prep <- prepare_model(data, spec)
prep$df$epi_y <- recode_logistic_outcome(prep$df$epi_y, data$types[[spec$dependent]])
map <- term_map(prep)
events <- sum(prep$df$epi_y == 1); non_events <- prep$n_used - events
too_few <- events == 0 || non_events == 0 || prep$n_used <= prep$rank
if (!too_few) {
  control <- glm.control(epsilon = 1e-8, maxit = 15)
  null_control <- glm.control(epsilon = 1e-12, maxit = 50)
  fitw <- with_warnings(glm(as.formula(prep$formula), data = prep$df, family = binomial(link = "logit"),
                            na.action = na.omit, control = control))
  fit <- fitw$value
  estimable_cols <- sort(fit$qr$pivot[seq_len(fit$rank)])
  fitted_p <- fitted(fit)
  separated <- any(grepl("fitted probabilities numerically 0 or 1", fitw$warnings, fixed = TRUE)) ||
    any(fitted_p <= 0 | fitted_p >= 1)
  if (separated || isTRUE(fit$converged)) {
    names <- term_names(prep); aliased_pos <- setdiff(seq_along(names), estimable_cols)
    extracted <- if (!separated) coef_extract(fit, map, spec$conf, wald = TRUE) else NULL
    result <- list(coef = list(), or = list(), or_ci_lower = list(), or_ci_upper = list(),
                   se = list(), z = list(), p = list())
    for (j in seq_along(names)) {
      term <- names[j]
      undefined <- j %in% aliased_pos || separated
      vals <- if (undefined) rep(list(NA_real_), 7) else {
        ex <- extracted[[j]]
        list(ex$estimate, exp(ex$estimate), exp(ex$lower), exp(ex$upper), ex$se, ex$stat, ex$p)
      }
      families <- c("coef", "or", "or_ci_lower", "or_ci_upper", "se", "z", "p")
      for (k in seq_along(families)) result[[families[k]]][[term]] <- epi_leaf(epi_scalar(vals[[k]]))
    }
    has_int <- "(Intercept)" %in% names(coef(fit)); n_used <- nobs(fit)
    null_form <- if (has_int) epi_y ~ 1 else epi_y ~ 0
    null_fit <- glm(null_form, data = prep$df, family = binomial(link = "logit"),
                    na.action = na.omit, control = null_control)
    xmat_full <- model.matrix(fit)
    xmat <- xmat_full[, estimable_cols, drop = FALSE]
    yv <- model.response(model.frame(fit))
    irls <- epiora_irls(xmat, yv)
    p0 <- rep(if (has_int) events / n_used else 0.5, n_used)
    null_neg2ll <- -2 * sum(dbinom(yv, size = 1, prob = p0, log = TRUE))
    neg2ll <- -2 * irls$loglik
    lr_stat <- null_neg2ll - neg2ll; lr_df <- fit$rank - as.integer(has_int)
    lr_p <- pchisq(lr_stat, lr_df, lower.tail = FALSE)
    score_test <- anova(null_fit, fit, test = "Rao")
    score_stat <- as.numeric(score_test[2, "Rao"]); score_df <- as.numeric(score_test[2, "Df"])
    score_p <- as.numeric(score_test[2, "Pr(>Chi)"])
    result$iterations <- epi_leaf(epi_scalar(irls$iterations))
    result$neg2ll <- epi_leaf(epi_scalar(neg2ll))
    result$lr <- list(stat = epi_leaf(epi_scalar(lr_stat)), df = epi_leaf(epi_scalar(lr_df)), p = epi_leaf(epi_scalar(lr_p)))
    result$score <- list(stat = epi_leaf(epi_scalar(score_stat)), df = epi_leaf(epi_scalar(score_df)), p = epi_leaf(epi_scalar(score_p)))
    result$n_used <- epi_leaf(epi_scalar(n_used))
    epi_walk(result)
  }
}
"##;
