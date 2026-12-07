# fixtures/model/*.json — REGRESS/LOGISTIC reference corpus (v1.2 Task 3).
# Deterministic synthetic data (no RNG); R is the numeric oracle under the
# owner-approved contract in docs/methods/regression.md.

# --- deterministic input datasets ---------------------------------------

n <- 60L; i <- seq_len(n)
x1 <- (i - 1) / 10
x2 <- ((i * 7) %% 13 - 6) / 3 + i / 100
grp <- rep(c("alpha", "beta", "gamma"), length.out = n)
noise <- (((i * 11) %% 7) - 3) * 0.04
ge <- ifelse(grp == "beta", 1.2, ifelse(grp == "gamma", 2, 0))
y <- 2 + 0.8 * x1 - 0.5 * x2 + ge + noise
y0 <- 1.4 * x1 - 0.6 * x2 + noise
write_dataset("model_regress_main", list(
  y = list(type = "real", values = y), y0 = list(type = "real", values = y0),
  x1 = list(type = "real", values = x1), x2 = list(type = "real", values = x2),
  grp = list(type = "text", values = grp),
  w = list(type = "integer", values = rep(c(1L, 2L, 3L, 4L), length.out = n))
))

n <- 50L; i <- seq_len(n)
x <- (i - 1) / 10
z <- ((i * 5) %% 11 - 5) / 4
noise <- (((i * 13) %% 9) - 4) * 0.03
ey <- 1 + 0.8 * x - 0.4 * z + noise
write_dataset("model_regress_edge", list(
  y = list(type = "real", values = ey), x = list(type = "real", values = x),
  x_copy = list(type = "real", values = x),
  x_ill = list(type = "real", values = x + 1e-4 * x^2),
  z = list(type = "real", values = z)
))

n <- 48L; i <- seq_len(n)
mx <- (i - 24) / 8
mg <- rep(c("a", "b", "c"), length.out = n)
mn <- (((i * 17) %% 11) - 5) * 0.05
my <- 1 + 0.7 * mx + ifelse(mg == "b", 0.8, ifelse(mg == "c", -0.4, 0)) + mn
mb <- as.integer(mx + ifelse(mg == "b", 0.4, ifelse(mg == "c", -0.4, 0)) +
  (((i * 19) %% 13) - 6) / 5 > 0.2)
my[c(5, 23)] <- NA; mb[c(11, 31)] <- NA; mx[c(3, 17)] <- NA; mg[c(8, 29)] <- NA
write_dataset("model_missing", list(
  y = list(type = "real", values = my),
  ybin = list(type = "integer", values = as.integer(mb)),
  x1 = list(type = "real", values = mx), grp = list(type = "text", values = mg)
))

n <- 80L; i <- seq_len(n)
lx <- (i - 41) / 20
lx2 <- ((i * 7) %% 13 - 6) / 4 + (i %% 5) / 20
lg <- rep(c("alpha", "beta", "gamma"), length.out = n)
le <- ifelse(lg == "beta", 0.5, ifelse(lg == "gamma", -0.3, 0))
ln <- (((i * 17) %% 11) - 5) / 5 * 2.2
ly <- as.integer(-0.1 + 0.9 * lx + 0.4 * lx2 + le + ln > 0)
write_dataset("model_logistic_main", list(
  y01 = list(type = "integer", values = as.integer(ly)),
  x1 = list(type = "real", values = lx), x2 = list(type = "real", values = lx2),
  x_copy = list(type = "real", values = lx), grp = list(type = "text", values = lg)
))

sx <- c(rep(c(-3, -2, -1), each = 4), rep(0, 4), rep(c(1, 2, 3), each = 2))
write_dataset("model_logistic_separation", list(
  x = list(type = "real", values = sx),
  y_complete = list(type = "integer", values = as.integer(sx > 0)),
  y_quasi = list(type = "integer", values = c(rep(0L, 12), 0L, 1L, 0L, 1L, rep(1L, 6)))
))

n <- 50L; i <- seq_len(n)
ox <- (i - 25) / 12
oy <- as.integer(ox + (((i * 7) %% 9) - 4) / 3 > 0)
write_dataset("model_logistic_outcomes", list(
  x = list(type = "real", values = ox),
  yes_no = list(type = "boolean", values = as.logical(oy)),
  one_two = list(type = "integer", values = ifelse(oy == 1L, 1L, 2L))
))

ncx <- c(seq(-0.036721, -0.034473, length.out = 24),
         seq(1.032852, 1.032896, length.out = 33))
ncy <- c(rep(0L, 24), rep(1L, 13), 0L, rep(1L, 19))
write_dataset("model_logistic_nonconvergence", list(
  x = list(type = "real", values = ncx),
  y = list(type = "integer", values = ncy)
))

write_dataset("model_too_few", list(
  y = list(type = "real", values = c(1, 2.2, 2.9)),
  ybin = list(type = "integer", values = c(0L, 1L, 0L)),
  x1 = list(type = "real", values = c(1, 2, 3)),
  x2 = list(type = "real", values = c(2, 1, 2))
))

# --- dataset/specification helpers --------------------------------------

read_model_dataset <- function(path) {
  raw <- jsonlite::fromJSON(path, simplifyVector = FALSE)
  conv <- function(col) {
    xs <- col$values
    nulls <- vapply(xs, is.null, logical(1))
    if (col$type == "text") {
      out <- rep(NA_character_, length(xs)); out[!nulls] <- as.character(unlist(xs[!nulls]))
    } else if (col$type == "boolean") {
      out <- rep(NA, length(xs)); out[!nulls] <- as.logical(unlist(xs[!nulls]))
    } else if (col$type == "integer") {
      out <- rep(NA_integer_, length(xs)); out[!nulls] <- as.integer(unlist(xs[!nulls]))
    } else {
      out <- rep(NA_real_, length(xs)); out[!nulls] <- as.numeric(unlist(xs[!nulls]))
    }
    out
  }
  types <- vapply(raw$columns, function(col) col$type, "")
  names(types) <- vapply(raw$columns, function(col) col$name, "")
  df <- as.data.frame(lapply(raw$columns, conv), check.names = FALSE)
  names(df) <- vapply(raw$columns, function(col) col$name, "")
  list(df = df, types = types)
}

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
level_string <- function(v, type) {
  if (type == "boolean") return(if (isTRUE(as.logical(v))) "TRUE" else "FALSE")
  if (type == "integer" || (is.numeric(v) && is.finite(v) && v == floor(v))) {
    return(format(as.integer(v), scientific = FALSE))
  }
  if (is.numeric(v)) return(format(v, digits = 15, scientific = FALSE, trim = TRUE))
  as.character(v)
}
base_columns <- function(info, x, type) {
  if (!info$categorical) return(info$var)
  vals <- x[!is.na(x)]
  lev <- if (type == "text") sort(unique(vals), method = "radix") else sort(unique(vals))
  paste0(info$var, "=", vapply(lev[-1], level_string, "", type))
}
cartesian_term_product <- function(pieces) {
  out <- pieces[[1]]
  for (piece in pieces[-1]) {
    base <- out
    out <- paste(rep(base, each = length(piece)), rep(piece, times = length(base)), sep = "*")
  }
  out
}
assert_cartesian_term_order <- function() {
  got <- cartesian_term_product(list(c("a=b", "a=c"), c("z=1", "z=2"), "x"))
  expected <- c("a=b*z=1*x", "a=b*z=2*x", "a=c*z=1*x", "a=c*z=2*x")
  stop_if(!identical(got, expected), "interaction Cartesian order is not first-factor-slowest")
  invisible(TRUE)
}
canonical_term <- function(term, df, types) {
  pieces <- lapply(term$infos, function(info) base_columns(info, df[[info$var]], types[[info$var]]))
  cartesian_term_product(pieces)
}
assert_cartesian_term_order()
prepare_model <- function(data, spec) {
  terms <- parse_spec_terms(spec$terms, data$types)
  vars <- unique(c(spec$dependent, unlist(lapply(terms, function(t) t$vars)), weight_var(spec)))
  keep <- stats::complete.cases(data$df[, vars, drop = FALSE])
  d <- data$df[keep, , drop = FALSE]
  for (term in terms) for (info in term$infos) {
    if (info$categorical) {
      x <- d[[info$var]]; type <- data$types[[info$var]]
      lev <- if (type == "text") sort(unique(x[!is.na(x)]), method = "radix") else sort(unique(x[!is.na(x)]))
      d[[info$var]] <- factor(x, levels = lev)
    }
  }
  canon <- unlist(lapply(terms, canonical_term, d, data$types), use.names = FALSE)
  rhs <- vapply(terms, function(t) paste(t$vars, collapse = ":"), "")
  form <- paste(spec$dependent, "~", if (!isTRUE(spec$intercept)) "0 + " else "",
                paste(rhs, collapse = " + "))
  xmat <- model.matrix(as.formula(form), d)
  q <- qr(xmat, tol = 1e-7)
  stop_if(length(canon) != ncol(xmat) - as.integer(isTRUE(spec$intercept)),
          paste("canonical expansion mismatch:", spec$dependent))
  list(df = d, terms = canon, formula = form, xmat = xmat, rank = q$rank,
       pivot = q$pivot, n_used = nrow(d), intercept = isTRUE(spec$intercept))
}
term_names <- function(prep) {
  c(if (prep$intercept) "(intercept)" else character(), prep$terms)
}
finite_num <- function(x, what) {
  stop_if(length(x) == 0 || !is.finite(x), paste("non-finite model oracle value:", what))
  unname(as.numeric(x))
}
weight_var <- function(spec) if (isTRUE(is.na(spec$weight))) NULL else spec$weight
write_model_fixture <- function(case, data_path, spec, results, classes, call) {
  if (length(results) == 0) results <- structure(list(), names = character())
  if (length(classes) == 0) classes <- structure(list(), names = character())
  fixture <- list(case = case, data = data_path, spec = spec, results = results,
                  class = classes, r = list(version = R.version.string, call = call))
  dir.create(file.path(FIXTURES_DIR, "model"), showWarnings = FALSE, recursive = TRUE)
  out <- file.path(FIXTURES_DIR, "model", paste0(case, ".json"))
  writeLines(jsonlite::toJSON(fixture, auto_unbox = TRUE, pretty = TRUE,
                              digits = I(17), na = "null"), out)
  message("wrote ", out)
}
term_map <- function(prep) {
  labels <- colnames(prep$xmat)
  has_int <- isTRUE(prep$intercept)
  if (has_int) {
    stop_if(length(labels) == 0 || labels[1] != "(Intercept)",
            "model matrix does not start with the intercept column")
    labels <- labels[-1]
  }
  stop_if(length(labels) != length(prep$terms),
          "canonical term count does not match the model-matrix columns")
  out <- vector("list", length(prep$terms) + as.integer(has_int))
  pos <- 1L
  if (has_int) {
    out[[1]] <- list(canonical = "(intercept)", r = "(Intercept)")
    pos <- 2L
  }
  for (j in seq_along(prep$terms)) {
    out[[pos + j - 1L]] <- list(canonical = prep$terms[[j]], r = labels[[j]])
  }
  canonical <- vapply(out, function(m) m$canonical, "")
  stop_if(!identical(canonical, term_names(prep)),
          "canonical term order does not match the registry order")
  out
}
format_term_map <- function(map) {
  paste(vapply(map, function(m) paste0(m$canonical, " -> ", m$r), ""), collapse = ", ")
}
assert_term_map <- function(map, fit) {
  r_names <- vapply(map, function(m) m$r, "")
  stop_if(!identical(r_names, names(coef(fit))),
          "canonical-term/R-coefficient map does not match coef(fit) labels")
  stop_if(!identical(r_names, colnames(model.matrix(fit))),
          "canonical-term/R-coefficient map does not match model.matrix labels")
  invisible(TRUE)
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
    list(estimate = co[k, "Estimate"], se = co[k, ncol(co) - 2],
         stat = co[k, ncol(co) - 1], p = co[k, ncol(co)],
         lower = ci[m$r, 1], upper = ci[m$r, 2])
  })
}
lm_oracle <- function(form, df, weight_values = NULL) {
  args <- list(formula = as.formula(form), data = df, na.action = na.omit)
  if (!is.null(weight_values)) args$weights <- weight_values
  do.call(lm, args)
}
model_call <- function(fitfun, form, weight = NULL, extra = "", map = NULL) {
  call <- paste0(fitfun, "(", form, ", data = df",
                 if (!is.null(weight)) paste0(", weights = ", weight) else "", extra,
                 ", na.action = na.omit)")
  if (!is.null(map)) call <- paste0(call, "; canonical->R coefficient map: ", format_term_map(map))
  call
}

# --- REGRESS --------------------------------------------------------------

model_regress <- function(case, data_path, spec, class = "closed_form") {
  data <- read_model_dataset(data_path)
  prep <- prepare_model(data, spec)
  map <- term_map(prep)
  results <- list(); classes <- list()
  if (prep$n_used <= prep$rank) {
    call <- paste0(model_call("lm", prep$formula, weight_var(spec), map = map),
                   "; typed error: model_too_few_cases")
    return(write_model_fixture(case, data_path, spec, results, classes, call))
  }
  weight <- weight_var(spec)
  w <- if (is.null(weight)) NULL else prep$df[[weight]]
  fit <- lm_oracle(prep$formula, prep$df, w)
  stop_if(is.null(weight) && !is.null(fit$weights),
          paste("unweighted lm spec picked up weights through data lookup:", case))
  names <- term_names(prep)
  extracted <- coef_extract(fit, map, spec$conf)
  for (j in seq_along(names)) {
    term <- names[j]; ex <- extracted[[j]]
    paths <- paste0("regress.", c("coef", "se", "t", "p", "ci_lower", "ci_upper"), ".", term)
    vals <- if (isTRUE(ex$aliased)) rep(list(list(undefined = "aliased")), 6) else
      list(ex$estimate, ex$se, ex$stat, ex$p, ex$lower, ex$upper)
    for (k in seq_along(paths)) {
      results[[paths[k]]] <- if (is.list(vals[[k]])) vals[[k]] else finite_num(vals[[k]], paths[k])
      classes[[paths[k]]] <- class
    }
  }
  s <- summary(fit); yv <- model.response(model.frame(fit))
  wu <- weights(fit); if (is.null(wu)) wu <- rep(1, length(yv))
  intercept <- "(Intercept)" %in% names(coef(fit))
  centre <- if (intercept) weighted.mean(yv, wu) else 0
  total_ss <- sum(wu * (yv - centre)^2); total_df <- nobs(fit) - as.integer(intercept)
  resid_ss <- deviance(fit); resid_df <- df.residual(fit)
  reg_df <- total_df - resid_df; reg_ss <- total_ss - resid_ss
  av <- c(regress.anova.regression.df = reg_df, regress.anova.regression.ss = reg_ss,
          regress.anova.regression.ms = reg_ss / reg_df,
          regress.anova.residual.df = resid_df, regress.anova.residual.ss = resid_ss,
          regress.anova.residual.ms = resid_ss / resid_df,
          regress.anova.total.df = total_df, regress.anova.total.ss = total_ss,
          regress.anova.total.ms = total_ss / total_df,
          regress.r_squared = s$r.squared, regress.f = s$fstatistic[["value"]],
          regress.f_p = pf(s$fstatistic[["value"]], s$fstatistic[["numdf"]],
                           s$fstatistic[["dendf"]], lower.tail = FALSE))
  for (nm in names(av)) {
    results[[nm]] <- finite_num(av[[nm]], nm); classes[[nm]] <- class
  }
  results <- results[order(names(results))]; classes <- classes[order(names(classes))]
  write_model_fixture(case, data_path, spec, results, classes,
                      model_call("lm", prep$formula, weight_var(spec), map = map))
}

# --- LOGISTIC -------------------------------------------------------------

epiora_irls <- function(xmat, yv) {
  beta <- numeric(ncol(xmat)); intercept_col <- match("(Intercept)", colnames(xmat))
  events <- sum(yv == 1); non_events <- sum(yv == 0)
  if (!is.na(intercept_col) && events > 0 && non_events > 0) beta[intercept_col] <- log(events / non_events)
  loglik <- function(b) {
    eta <- drop(xmat %*% b)
    sum(yv * eta - (pmax(eta, 0) + log1p(exp(-abs(eta)))))
  }
  ll_old <- loglik(beta)
  for (iter in seq_len(15)) {
    p <- drop(plogis(xmat %*% beta)); u <- drop(crossprod(xmat, yv - p))
    info <- crossprod(xmat, xmat * p * (1 - p))
    beta_new <- beta + drop(solve(info, u)); ll_new <- loglik(beta_new)
    p_new <- drop(plogis(xmat %*% beta_new))
    if (any(p_new <= 1e-8 | p_new >= 1 - 1e-8) || max(abs(beta_new - beta)) > 100) {
      return(list(status = "separation", iterations = iter, beta = beta_new, loglik = ll_new))
    }
    if (0 <= ll_new - ll_old && ll_new - ll_old < 1e-5) {
      return(list(status = "converged", iterations = iter, beta = beta_new, loglik = ll_new))
    }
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
model_logistic <- function(case, data_path, spec) {
  data <- read_model_dataset(data_path)
  prep <- prepare_model(data, spec)
  prep$df[[spec$dependent]] <- recode_logistic_outcome(prep$df[[spec$dependent]], data$types[[spec$dependent]])
  map <- term_map(prep)
  results <- list(); classes <- list()
  events <- sum(prep$df[[spec$dependent]] == 1); non_events <- prep$n_used - events
  too_few <- events == 0 || non_events == 0 || prep$n_used <= prep$rank
  call0 <- paste0(model_call("glm", prep$formula,
                             extra = ", family = binomial(link = \"logit\")", map = map),
                  "; outcome recode per docs/methods/regression.md")
  if (too_few) {
    return(write_model_fixture(case, data_path, spec, results, classes,
                               paste0(call0, "; typed error: model_too_few_cases")))
  }
  fit <- glm(as.formula(prep$formula), data = prep$df, family = binomial(link = "logit"),
             na.action = na.omit)
  assert_term_map(map, fit)
  estimable_cols <- sort(fit$qr$pivot[seq_len(fit$rank)])
  xmat_full <- model.matrix(fit)
  xmat <- xmat_full[, estimable_cols, drop = FALSE]
  yv <- model.response(model.frame(fit))
  irls <- epiora_irls(xmat, yv)
  stop_if(case == "logistic_nonconvergence" && irls$status != "not_converged",
          paste("logistic_nonconvergence no longer reaches model_not_converged:", irls$status))
  if (irls$status == "not_converged") {
    return(write_model_fixture(case, data_path, spec, results, classes,
                               paste0(call0, "; typed error: model_not_converged")))
  }
  names <- term_names(prep)
  aliased_pos <- setdiff(seq_along(names), estimable_cols)
  extracted <- if (irls$status == "converged") coef_extract(fit, map, spec$conf, wald = TRUE) else NULL
  for (j in seq_along(names)) {
    term <- names[j]
    reason <- if (j %in% aliased_pos) "aliased" else if (irls$status == "separation") "separation" else NULL
    paths <- paste0("logistic.", c("coef", "or", "or_ci_lower", "or_ci_upper", "se", "z", "p"), ".", term)
    vals <- if (!is.null(reason)) rep(list(list(undefined = reason)), 7) else {
      ex <- extracted[[j]]
      list(ex$estimate, exp(ex$estimate), exp(ex$lower), exp(ex$upper), ex$se, ex$stat, ex$p)
    }
    for (k in seq_along(paths)) {
      results[[paths[k]]] <- if (is.list(vals[[k]])) vals[[k]] else finite_num(vals[[k]], paths[k])
      classes[[paths[k]]] <- "iterative"
    }
  }
  has_int <- "(Intercept)" %in% names(coef(fit))
  n_used <- nobs(fit); p0 <- rep(if (has_int) events / n_used else 0.5, n_used)
  null_neg2ll <- -2 * sum(dbinom(yv, size = 1, prob = p0, log = TRUE))
  neg2ll <- -2 * irls$loglik
  u <- colSums(xmat * (yv - p0)); info <- crossprod(xmat, xmat * p0 * (1 - p0))
  score_stat <- drop(crossprod(u, solve(info, u)))
  test_df <- fit$rank - as.integer(has_int)
  gv <- c(logistic.iterations = irls$iterations, logistic.neg2ll = neg2ll,
          logistic.lr.stat = null_neg2ll - neg2ll, logistic.lr.df = test_df,
          logistic.lr.p = pchisq(null_neg2ll - neg2ll, test_df, lower.tail = FALSE),
          logistic.score.stat = score_stat, logistic.score.df = test_df,
          logistic.score.p = pchisq(score_stat, test_df, lower.tail = FALSE),
          logistic.n_used = n_used)
  for (nm in names(gv)) {
    results[[nm]] <- finite_num(gv[[nm]], nm); classes[[nm]] <- "iterative"
  }
  results <- results[order(names(results))]; classes <- classes[order(names(classes))]
  write_model_fixture(case, data_path, spec, results, classes, call0)
}

# --- cases ----------------------------------------------------------------

D <- function(id) file.path("fixtures", "data", paste0(id, ".dataset.json"))
sp <- function(kind, dependent, terms, weight = NA, intercept = TRUE, conf = 0.95) {
  list(kind = kind, dependent = dependent, terms = as.list(terms), weight = weight,
       intercept = intercept, conf = conf)
}
model_regress("regress_continuous", D("model_regress_main"), sp("regress", "y", c("x1", "x2")))
model_regress("regress_categorical", D("model_regress_main"), sp("regress", "y", c("x1", "(grp)")))
model_regress("regress_interaction", D("model_regress_main"), sp("regress", "y", c("x1", "(grp)", "x1*(grp)")))
model_regress("regress_weights", D("model_regress_main"), sp("regress", "y", c("x1", "x2"), weight = "w"))
model_regress("regress_no_intercept", D("model_regress_main"), sp("regress", "y0", c("x1", "x2"), intercept = FALSE))
model_regress("regress_exact_collinearity", D("model_regress_edge"), sp("regress", "y", c("x", "x_copy", "z")))
model_regress("regress_ill_conditioned", D("model_regress_edge"), sp("regress", "y", c("x", "x_ill", "z")), class = "iterative")
model_regress("regress_missing", D("model_missing"), sp("regress", "y", c("x1", "(grp)")))
model_regress("regress_too_few", D("model_too_few"), sp("regress", "y", c("x1", "x2")))

model_logistic("logistic_continuous", D("model_logistic_main"), sp("logistic", "y01", c("x1", "x2")))
model_logistic("logistic_categorical", D("model_logistic_main"), sp("logistic", "y01", c("x1", "(grp)")))
model_logistic("logistic_interaction", D("model_logistic_main"), sp("logistic", "y01", c("x1", "(grp)", "x1*(grp)")))
model_logistic("logistic_no_intercept", D("model_logistic_main"), sp("logistic", "y01", c("x1", "x2"), intercept = FALSE))
model_logistic("logistic_exact_collinearity", D("model_logistic_main"), sp("logistic", "y01", c("x1", "x_copy")))
model_logistic("logistic_complete_separation", D("model_logistic_separation"), sp("logistic", "y_complete", "x"))
model_logistic("logistic_quasi_separation", D("model_logistic_separation"), sp("logistic", "y_quasi", "x"))
model_logistic("logistic_nonconvergence", D("model_logistic_nonconvergence"), sp("logistic", "y", "x"))
model_logistic("logistic_missing", D("model_missing"), sp("logistic", "ybin", c("x1", "(grp)")))
model_logistic("logistic_yes_no", D("model_logistic_outcomes"), sp("logistic", "yes_no", "x"))
model_logistic("logistic_one_two", D("model_logistic_outcomes"), sp("logistic", "one_two", "x"))
model_logistic("logistic_too_few", D("model_too_few"), sp("logistic", "ybin", c("x1", "x2")))

# Conditioning measurement required by Task 3 Step 4: R lm QR versus the
# normal equations on the same ill-conditioned design (after listwise deletion).
mc_data <- read_model_dataset(D("model_regress_edge"))
mc_spec <- sp("regress", "y", c("x", "x_ill", "z"))
mc <- prepare_model(mc_data, mc_spec); mc$intercept <- TRUE
mc_fit <- lm_oracle(mc$formula, mc$df)
stop_if(!is.null(mc_fit$weights), "unweighted ill-conditioned lm picked up weights")
coef_qr <- coef(mc_fit)
coef_ne <- drop(solve(crossprod(mc$xmat), crossprod(mc$xmat, mc$df$y)))
diff <- abs(coef_qr - coef_ne)
rel <- ifelse(coef_qr == 0, diff, diff / abs(coef_qr))
message(sprintf("model.measurement regress_ill_conditioned worst_abs=%0.17g worst_rel=%0.17g",
                max(diff), max(rel)))
