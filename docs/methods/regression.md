# REGRESS and LOGISTIC method notes (v1.2 Task 2)

**Status:** proposed scope for owner review. This is the contract Tasks 3–9 implement unless the owner
changes it in the Task 2 review. R remains the numeric oracle; Epi Info 7 is the compatibility reference.

## Sources read

Epi Info 7 Community Edition, commit `4cd353c62c40b78d9d1f013b0f5a2bb685a5fca6` (Apache-2.0, decision D2):

- `Epi.Core.Interpreter/grammar/EpiInfo.Analysis.Grammar.grm` — LOGISTIC syntax lines 727–747, terms lines
  749–751, REGRESS syntax line 877, OUTTABLE key list lines 1220–1223.
- `Epi.Core.Interpreter/Rules/Rule_LinearRegression.cs` — REGRESS parse and option extraction, especially
  lines 26–44, 153–173, 212–251 and 258–317.
- `Epi.Core.Interpreter/Rules/Rule_LogisticRegression.cs` — LOGISTIC parse and option extraction, especially
  lines 28–42, 96–129, 131–223 and 231–430.
- `StatisticsRepository/EILinearRegression.vb` — linear defaults, data selection, dummy expansion, missing
  handling, weights, calculations and output, especially lines 115–162, 164–267, 272–317, 955–1077 and
  1083–1314.
- `StatisticsRepository/EILogisticRegression.vb` — logistic defaults, data selection, outcome handling,
  missing handling, likelihood callbacks and iteration control inputs, especially lines 366–455, 715–920,
  926–1272, 1436–1492 and 1617–1687.
- `StatisticsRepository/EIDummyVariables.vb` — reference-level and interaction expansion, especially lines
  67–284, 287–478, 562–630 and 633–719.
- `StatisticsRepository/EIMatrix.vb` — Newton–Raphson/IRLS loop, ridge retry, convergence and matrix
  tolerance, especially lines 506–701.
- `StatisticsRepository/EILogisticOutput.vb` — logistic output table and model tests, especially lines 4–133.
- CDC user guide, Classic Analysis “Use the LOGISTIC Command” and Visual Dashboard “Advanced Statistics”
  (checked 2026-12-06): the dependent variable is dichotomous Yes/No or numeric 0/1; records with missing
  values are excluded; independent 0 is false and any other value is true.

The plan's shorthand names `Rule_Regress.cs`/`Rule_Logistic.cs` do not exist at this commit. The corresponding
files are `Rule_LinearRegression.cs` and `Rule_LogisticRegression.cs`; this note uses those real file names.

## Grammar and v1.2 option scope

The grammar shares one option production between the two commands:

```text
LOGISTIC Identifier '=' <TermList> <LogisticOpts>
REGRESS  Identifier '=' <TermList> <LogisticOpts>

<BaseTerm> ::= Identifier | '(' Identifier ')'
<Term>     ::= <BaseTerm> | <Term> '*' <BaseTerm>
<TermList> ::= <Term> | <TermList> <Term>

<LogisticOpt> ::= TITLETEXT '=' String
               | WEIGHTVAR '=' Identifier
               | LINKFUNCTION '=' LOG
               | MATCHVAR '=' Identifier
               | PVALUE '=' Percentage
               | PVALUE '=' RealLiteral
               | OUTTABLE '=' Identifier <KeyVarList>
               | NOINTERCEPT
```

| Syntax or option | REGRESS in v1.2 | LOGISTIC in v1.2 | Source and reason |
|---|---:|---:|---|
| dependent variable `y` | yes | yes | Grammar lines 727 and 877. |
| independent term list | yes | yes | Grammar lines 749–751. |
| continuous term `x` | yes | yes | Bare terms; see “Design matrix”. |
| categorical term `(x)` | yes | yes | Parentheses force dummy coding in the rule classes. |
| interaction `a*b` | yes | yes | Grammar line 750; expansion in `EIDummyVariables.vb` lines 562–630. |
| `NOINTERCEPT` | yes | yes | Grammar line 747; rule classes set `Intercept=false`. |
| `WEIGHTVAR=x` | yes | **no** | In scope only for REGRESS by v1.2 spec §5.1. A LOGISTIC use is `model_unsupported_option` in v1.2 even though the shared grammar and Epi statistic accept it. |
| `PVALUE=p` | yes | yes | Confidence level for Wald confidence limits; see “PVALUE”. |
| `MATCHVAR=x` | no | **no — v1.5** | Conditional logistic regression is explicitly outside v1.2 (spec §1 non-goals). Report `model_unsupported_option`. |
| `OUTTABLE=t [KEYVARS=…]` | **no** | **no** | Parsed by the grammar, but at this commit the regression rule classes do not pass it into the statistic and the residual-writing code is commented out or disconnected (`EILogisticOutput.vb` lines 274–390). Not a v1.2 numeric output; report `model_unsupported_option`. |
| `LINKFUNCTION=LOG` | no | **no** | Selects Epi's log-binomial risk-ratio model (`Rule_LogisticRegression.cs` lines 378–381; `Epi.Analysis.Statistics/LogisticRegression.cs` lines 40–47), not the unconditional logistic contract of v1.2. Report `model_unsupported_option`. |
| `TITLETEXT="…"` | yes, note-only | yes, note-only | Parsed but performs no numeric role in the rule classes. It may be carried as display metadata; it never changes a number. |

The register rows list only the v1.2 in-scope model options plus note-only `TITLETEXT`. The unsupported
options above are still parsed by the grammar; Task 6 must reject them with the typed error named here rather
than silently ignoring them.

## Term naming used by Epiora's registry

Epi Info's displayed labels use forms such as `VAR (level/base)` and `CONSTANT`
(`EIDummyVariables.vb` lines 633–679). Epiora uses stable registry terms instead:

- `(intercept)` — intercept column, when present;
- `<var>` — one continuous column;
- `<var>=<level>` — one dummy column for non-reference `<level>` of categorical `<var>`;
- `<a>*<b>` — an interaction, composed level-wise as needed (for example `a=1*b=x` uses the same `*`
  composition rule); no spaces.

Term values are the underlying values in canonical dataset order/text form, not display labels. The intercept
is `(intercept)` even though Epi Info displays `CONSTANT` (`EILinearRegression.vb` line 1208;
`EILogisticRegression.vb` line 1138).

## Design matrix and coding

1. **Continuous or categorical.** Bare numeric/date terms are continuous unless parentheses force them to be
   categorical. Text, categorical and Yes/No terms are categorical; in LOGISTIC the source also treats a
   non-numeric or at-most-two-value unsorted term as categorical (`EILogisticRegression.vb` lines 874–888),
   while REGRESS treats byte-valued unsorted terms as categorical (`EILinearRegression.vb` lines 1042–1055).
   Parenthesized terms are always categorical (`Rule_LinearRegression.cs` lines 212–227;
   `Rule_LogisticRegression.cs` lines 148–180).
2. **Reference level.** Epi Info sorts distinct values ascending and excludes the first non-missing level as
   the reference. A two-level variable creates one dummy for the second level; a multi-level variable creates
   one dummy per remaining level (`EIDummyVariables.vb` lines 194–250 and 388–445). CDC's user documentation
   says the comparison is relative to the lowest value in sort order. Under Epiora's proposed full listwise
   deletion (item 7), missing is never a model level in v1.2.
3. **Boolean/dichotomous predictors.** Zero or false is the reference/non-event value; one, true, yes or any
   other non-zero numeric value is true, matching the CDC text quoted above. Epi Yes/No fields are stored as
   1 = Yes and 0 = No.
4. **Interactions.** Epi Info expands interactions as the Cartesian product of the underlying continuous or
   dummy columns (`RecursiveFactorialize`, `EIDummyVariables.vb` lines 27–65). Epiora uses the same design
   columns and the canonical names above.
5. **Intercept.** Present by default and omitted by `NOINTERCEPT`
   (`Rule_LinearRegression.cs` lines 156–163; `Rule_LogisticRegression.cs` lines 109–118).
6. **Weights.** REGRESS `WEIGHTVAR` is a positive case/frequency-style weight in Epi Info: the outcome and
   design row are multiplied by `sqrt(weight)`, non-positive weights are rejected, and rows with missing
   weights are excluded (`EILinearRegression.vb` lines 115–162 and 1239–1248). Epiora's R oracle uses
   `lm(..., weights = w)`. LOGISTIC weights are outside v1.2 scope.
7. **Missing values.** The pinned implementation is not full listwise deletion over every model term in
   LOGISTIC. When `INCLUDE-MISSING` is false, its upfront non-null filter is built only for match, weight
   and unsorted variables (`EILogisticRegression.vb` lines 857–888) and applied at lines 913–917; explicit
   parenthesized discrete terms are not added to that filter (lines 846–855). In the LOGISTIC row loader,
   missing outcomes are skipped (lines 1160–1165), missing weights are skipped (lines 1194–1203), then a
   missing predictor value is converted to an empty string (lines 1206–1210). For dummy types 2/4 the empty
   string matches no non-reference level, so every dummy column for that categorical term stays zero
   (lines 1222–1232); only continuous type-3 terms reject the row (lines 1233–1243). Thus a missing explicit
   categorical predictor is encoded as the all-zero/reference row in pinned LOGISTIC (including interactions
   built from those zero columns), while a missing unsorted LOGISTIC term has already been removed by the
   upfront filter. REGRESS is different: it selects only rows whose independent variables are all non-null
   before loading them (`EILinearRegression.vb` lines 1141–1159), then applies the same
   outcome/weight/continuous missing rules in its row loader (lines 1227–1231, 1239–1248 and 1278–1287).
   **Epiora divergence — owner decision** — v1.2 uses full listwise deletion for both commands: a row is
   excluded when the outcome, weight or any model term is missing. This matches pinned REGRESS for null
   independent values and the CDC user-guide text, but deliberately differs from pinned LOGISTIC for explicit
   categorical predictors. `logistic.n_used` is the post-deletion row count, and the R oracle uses
   `na.action = na.omit`.

## LOGISTIC outcome coding

The v1.2 event is coded 1 and the non-event 0 before fitting:

| Input form | Event (`y=1`) | Non-event (`y=0`) | Source/scope |
|---|---|---|---|
| Yes/No field | Yes, stored 1 | No, stored 0 | CDC user guide; `AnalysisStatisticExecuteHost.cs` lines 155–158 maps the field to Boolean. |
| Boolean TRUE/FALSE | TRUE | FALSE | VB Boolean true may arrive as -1 and is normalised to 1 (`EILogisticRegression.vb` lines 1171–1175). |
| numeric 0/1 | 1 | 0 | CDC Visual Dashboard text; likelihood treats 0 as control and non-zero as case (`EILogisticRegression.vb` lines 1469–1473). |
| numeric 1/2 | 1 | 2 | **Epiora divergence — owner decision** — recode to 1/0 before IRLS. The open-source statistic has no explicit 1/2 recode and CDC's text blesses 0/1 rather than 1/2, so this is a v1.2 compatibility choice rather than measured Epi behaviour. |
| anything else or three or more levels | — | — | Not a v1.2 unconditional logistic outcome; typed `model_unsupported_option` (or `invalid_input` before modelling if the value type is non-numeric/non-Boolean). Never silently choose an event. |

A string dependent variable is rejected by Epi (`EILogisticRegression.vb` lines 1160–1168). “No cases” and
“no controls” are errors in Epi's first-likelihood setup (`EILogisticRegression.vb` lines 1655–1675); in
Epiora they are typed undefined/error results rather than panics.

## PVALUE and confidence limits

The pinned grammar accepts `PVALUE` as a percentage or a real literal (grammar lines 744–745), but the two
pinned commands do not implement a clean common confidence-level option:

- REGRESS: the rule strips `%` and passes the numeric text as `P` (`Rule_LinearRegression.cs` lines 165–173),
  but the displayed coefficient interval does not use it. The statistic starts `tScore` at 1.9 and increments
  it until `PFromT(tScore, df) <= 0.025` — a hard-coded two-sided 95% t critical value
  (`EILinearRegression.vb` lines 239–243) — then prints hard-coded `95% LCL/UCL` headers (line 268) and uses
  that `tScore` in the displayed limits (lines 306–312).
- LOGISTIC: the rule strips `%` before storing the numeric text in both `SetProperties("P")` and the
  input-variable list (`Rule_LogisticRegression.cs` lines 120–128). The SetProperties pass treats that number
  as a fraction without dividing it (`EILogisticRegression.vb` lines 787–797); the later input-variable pass
  divides it by 100 first (lines 895–905). Because the rule populates both paths, the input-variable pass is
  the one that survives for command input: `PVALUE=95%` becomes confidence level 0.95, while `PVALUE=0.95`
  becomes 0.0095 rather than 0.95. Percent and real forms therefore are not equivalent in the pinned
  implementation.

**Epiora divergence — owner decision** — `PVALUE` is the **confidence level**, not a significance threshold,
for v1.2. Normalise `95%` and `0.95` both to confidence level 0.95; validate the range `(0, 1)`. The default
is 0.95. Wald coefficient limits use `confint.default` in R for both models:

```r
ci <- confint.default(fit, level = conf_level)
```

Epi's LOGISTIC output forms Wald odds-ratio limits as `exp(beta ± z * se)` and clips an upper exponent over 30
to `1.0E20` (`EILogisticOutput.vb` lines 37–49). Epiora does not copy that display clip or the pinned parsing
asymmetry. Any Epi-versus-R difference caused by the Epiora interval contract is a Task 7 method-choice
record, not a tolerance change.

## Numerical methods

- **Epiora REGRESS:** Householder QR on the design matrix, as required by v1.2 spec §5.2. Do not copy Epi's
  normal-equation/inverse implementation (`EILinearRegression.vb` lines 164–203) into Epiora; Epi is the
  compatibility reference, while R and QR conditioning drive Epiora's implementation. This is an
  implementation-method difference, not a claim about Epi's algorithm.
- **Rank rule:** use R's QR pivot tolerance, `tol = 1e-7` (`lm.fit`/`qr` defaults), to detect linearly
  dependent columns. Later aliased columns are dropped as R does, named in `dropped`/notes, and their
  coefficient-family outputs are `Undefined { reason: "aliased" }`; the remaining coefficients are reported.
  **Epiora divergence — owner decision** — Epiora follows R for exact collinearity instead of pinned Epi's
  matrix failure: REGRESS returns `Error: Matrix Tolerance Exceeded` for a singular normal-equation matrix
  (`EILinearRegression.vb` lines 695–703), and LOGISTIC raises `Matrix Tolerance Exceeded` in the IRLS loop
  (`EIMatrix.vb` lines 664–675).
- **Epiora LOGISTIC:** unconditional Newton–Raphson/IRLS. Epi's likelihood is the ordinary Bernoulli
  log-likelihood, with score and information accumulated row-wise (`EILogisticRegression.vb` lines 1436–1492).
  Start at zero coefficients except that an intercept present in the model starts at
  `log(events/(n_used-events))` when both counts are positive; otherwise start at zero. This mirrors Epi's
  first-intercept choice (`EILogisticRegression.vb` lines 1630–1663). Epi then makes a second zero-start
  attempt if the first attempt fails convergence (`EILogisticRegression.vb` lines 246–276 and 503–541).
  **Epiora divergence — owner decision** — Epiora does not perform that second retry; one deterministic IRLS
  run either converges, is classified as separated/rank-deficient, or returns `model_not_converged`.
- **Epi's measured convergence behaviour:** the defaults are 15 iterations, convergence tolerance 1e-5 and
  matrix tolerance 1e-6 (`EILogisticRegression.vb` lines 724–729). In the unconditional loop the initial
  likelihood is iteration 1 and the `For` loop nominally covers iterations 2 through 15 (`EIMatrix.vb` lines
  563–605). If `oldll - newll > 1e-5` (a decrease beyond tolerance), the code restores the previous
  coefficients and score, rebuilds the previous Jacobian with a ridge-inflated diagonal, and retries: ridge
  starts at 0.0001 and is multiplied by 4 on each retry; when ridge is no longer below 1000 the decrease
  raises `Regression not converging` (`EIMatrix.vb` lines 614–644). Each ridge retry decrements
  `mintIterations` before the `For` increment, so a ridge retry does not consume one of the 15 counted
  iterations; 15 is therefore a cap on counted non-ridge iterations, not a hard cap on likelihood evaluations
  or Newton attempts. Otherwise, if `newll - oldll < 1e-5`, the loop exits as converged after restoring the
  old coefficients and decrementing the iteration counter (lines 645–649). Because the first branch has
  already handled decreases beyond tolerance, this second branch includes small decreases as well as
  non-negative increases below tolerance. `mboolConverge` is initialised `True` (line 527), and the loop has
  no separate post-loop branch that sets it false merely because the nominal count is exhausted (lines
  689–701). Epi's rule is therefore not “non-negative increase below 1e-5”.
- **v1.2 convergence rule and cap:** **Epiora divergence — owner decision** — Epiora keeps a stricter,
  simpler rule than pinned Epi. One iteration is one Newton–Raphson update followed by evaluation of the
  updated log-likelihood; the initial evaluation does not count as an iteration. Run at most 15 such updates.
  Convergence means `0 <= ll_new - ll_old < 1e-5`. There are no ridge retries. If the update is singular or
  the likelihood cannot be evaluated, classify separation/rank problems first; otherwise stop as
  `model_not_converged`. If the criterion is still unmet after the 15th update, return typed
  `model_not_converged` with iteration count 15 and no estimates. R's `glm` defaults differ (`epsilon = 1e-8`,
  `maxit = 25`); corpus cases are compared at `iterative` tolerance and any material Epi/R divergence is
  recorded at Task 7 rather than absorbed by a tolerance change.
- **Separation rule and attribution:** after each IRLS update, flag separation when any complete-case fitted
  probability is `<= 1e-8` or `>= 1 - 1e-8`, or when `max(abs(beta_new - beta_old)) > 100` before convergence.
  Detection stops the iteration loop immediately, and the triggering update is counted in
  `logistic.iterations`. The stopped fit is the updated coefficient vector `beta_new` and its evaluated
  log-likelihood, not the previous iteration. Separation is a property of the fitted linear predictor and
  can arise from a combination of continuous, dummy and interaction columns, so no per-term attribution is
  defensible.
  **Epiora divergence — owner decision** — when separation is detected, every non-aliased coefficient-family
  output for every design column — `(intercept)`, every continuous `<var>`, every dummy `<var>=<level>` and
  every interaction column `<a>*<b>` — is `Undefined { reason: "separation" }`: `logistic.coef.<term>`,
  `logistic.or.<term>`, `logistic.or_ci_lower.<term>`, `logistic.or_ci_upper.<term>`, `logistic.se.<term>`,
  `logistic.z.<term>` and `logistic.p.<term>`. Pivot-dropped aliased columns keep
  `Undefined { reason: "aliased" }` because aliasing is structural and is classified before fitting; thus no
  coefficient-family output is reported as a number in a separated fit. `logistic.iterations`,
  `logistic.neg2ll`, `logistic.lr.{stat,df,p}`, `logistic.score.{stat,df,p}` and `logistic.n_used` remain
  reported when finite: the first two describe the finite stopped fit, the LR/score rows are global tests
  computed with the rank-aware formulas below, and `n_used` is the input row count. Separation alone does not
  make those outputs undefined. The run carries the typed `model_separation` note. Epi has no such separation
  attribution and instead surfaces matrix-tolerance/non-convergence paths (`EIMatrix.vb` lines 664–693).

## Output contract and R expressions

In these expressions `fit` is the fitted R model, `co <- coef(summary(fit))`, `conf_level` is the
normalised `PVALUE`, `fit0` is the intercept-only logistic fit, and all data are after the same listwise
deletion. `<terms>` means the R formula assembled to produce the same design columns and reference levels
specified above (`factor()`/interaction terms as needed). In the tables, `term` means the R coefficient-label
corresponding to Epiora's canonical registry term; fixture generation must record that explicit mapping in
`r.call` because R's native labels (`factor(x)a` and similar) differ from `<var>=<level>`.

### REGRESS

```r
fit <- lm(y ~ <terms>, data = df, na.action = na.omit)               # or y ~ 0 + <terms>
fit <- lm(y ~ <terms>, data = df, weights = w, na.action = na.omit)  # with WEIGHTVAR
co <- coef(summary(fit))
ci <- confint.default(fit, level = conf_level)
s <- summary(fit)
y_used <- model.response(model.frame(fit))
w_used <- weights(fit)
if (is.null(w_used)) w_used <- rep(1, length(y_used))
centre <- if ("(Intercept)" %in% names(coef(fit))) weighted.mean(y_used, w_used) else 0
total_ss <- sum(w_used * (y_used - centre)^2)
total_df <- nobs(fit) - as.integer("(Intercept)" %in% names(coef(fit)))
resid_ss <- deviance(fit)
resid_df <- df.residual(fit)
reg_df <- total_df - resid_df
reg_ss <- total_ss - resid_ss
```

| Registry path | Value | R expression |
|---|---|---|
| `regress.coef.<term>` | coefficient | `co[term, "Estimate"]` |
| `regress.se.<term>` | coefficient standard error | `co[term, "Std. Error"]` |
| `regress.t.<term>` | coefficient / SE | `co[term, "t value"]` |
| `regress.p.<term>` | two-sided t-test p-value | `co[term, "Pr(>|t|)"]` |
| `regress.ci_lower.<term>` | Wald lower confidence limit | `ci[term, 1]` |
| `regress.ci_upper.<term>` | Wald upper confidence limit | `ci[term, 2]` |
| `regress.r_squared` | unadjusted R² | `s$r.squared` |
| `regress.anova.regression.df` | regression degrees of freedom | `reg_df` |
| `regress.anova.regression.ss` | regression sum of squares | `reg_ss` |
| `regress.anova.regression.ms` | regression mean square | `reg_ss / reg_df` |
| `regress.anova.residual.df` | residual degrees of freedom | `resid_df` |
| `regress.anova.residual.ss` | residual sum of squares | `resid_ss` |
| `regress.anova.residual.ms` | residual mean square | `resid_ss / resid_df` |
| `regress.anova.total.df` | total degrees of freedom | `total_df` |
| `regress.anova.total.ss` | centred total sum of squares (uncentred when no intercept) | `total_ss` |
| `regress.anova.total.ms` | total mean square | `total_ss / total_df` |
| `regress.f` | model F statistic | `s$fstatistic[["value"]]` |
| `regress.f_p` | F-test p-value | `pf(s$fstatistic[["value"]], s$fstatistic[["numdf"]], s$fstatistic[["dendf"]], lower.tail = FALSE)` |

Epi's displayed REGRESS table contains coefficient, confidence limits, standard error, an F formed as
`(coef/se)^2`, p-value, R², ANOVA regression/residual/total rows and model F (`EILinearRegression.vb` lines
263–317). Epiora names the coefficient statistic `regress.t.<term>` because the registry contract specifies
`t`, and R computes it as a t statistic; the square of that value is Epi's displayed per-term F.

### LOGISTIC

```r
fit <- glm(y ~ <terms>, family = binomial(link = "logit"), data = df, na.action = na.omit)   # or y ~ 0 + <terms>
co <- coef(summary(fit))
beta <- coef(fit)
ci <- confint.default(fit, level = conf_level)
has_intercept <- "(Intercept)" %in% names(coef(fit))
fit0 <- glm(y ~ 1, family = binomial(link = "logit"), data = df, na.action = na.omit)

# R keeps NA coefficients for pivot-dropped aliased terms.
estimable_coef <- !is.na(coef(fit))                       # sum(estimable_coef) == fit$rank
xmat_full <- model.matrix(fit)
estimable_cols <- sort(fit$qr$pivot[seq_len(fit$rank)])   # pivot-selected estimable columns
xmat <- xmat_full[, estimable_cols, drop = FALSE]         # aliased columns dropped

# NOINTERCEPT null: zero coefficients, hence fixed p = 0.5 on every row.
null_deviance <- if (has_intercept) deviance(fit0) else 2 * nobs(fit) * log(2)
lr_stat <- null_deviance - deviance(fit)
lr_df <- fit$rank - as.integer(has_intercept)

# Rao score statistic against the same null, using only estimable columns.
yv <- model.response(model.frame(fit))
p0 <- if (has_intercept) {
  rep(plogis(coef(fit0)[["(Intercept)"]]), nobs(fit))
} else {
  rep(0.5, nobs(fit))
}
u <- colSums(xmat * (yv - p0))
info <- crossprod(xmat, xmat * p0 * (1 - p0))
score_stat <- drop(crossprod(u, solve(info, u)))
score_df <- fit$rank - as.integer(has_intercept)
```

`fit$rank` is the estimable rank of the fitted design. In a rank-deficient fit R retains `NA` coefficients
for aliased terms, so `length(coef(fit))` and `ncol(model.matrix(fit))` count dropped columns and must not be
used for global-test degrees of freedom. `fit$qr$pivot` is the pivot order; its first `fit$rank` entries are
the estimable columns and its remaining entries are the pivot-selected aliased columns. The score statistic
above drops those aliased columns before forming the score vector and information matrix, so the matrix is
invertible for the positive null probabilities used here. Both LR and score df are the estimable rank minus
one intercept dimension for an intercept model, or the estimable rank for a `NOINTERCEPT` model. For a
full-rank intercept model this manual Rao expression is the same test as `anova(fit0, fit, test = "Rao")`;
the manual expression is the contract because it remains defined for pivot-selected rank deficiency and for
the fixed-zero null.

For a `NOINTERCEPT` logistic fit, the intercept-only comparison in the Task 5 interface is not nested. The
v1.2 proposal therefore uses the zero-coefficient fixed-`p=0.5` null for `logistic.lr.*` and
`logistic.score.*`; for an intercept fit it uses the intercept-only null exactly as Task 5 states. This is an
explicit owner-review scope decision.

| Registry path | Value | R expression |
|---|---|---|
| `logistic.coef.<term>` | logit coefficient | `co[term, "Estimate"]` |
| `logistic.or.<term>` | odds ratio | `exp(beta[[term]])` |
| `logistic.or_ci_lower.<term>` | Wald odds-ratio lower limit | `exp(ci[term, 1])` |
| `logistic.or_ci_upper.<term>` | Wald odds-ratio upper limit | `exp(ci[term, 2])` |
| `logistic.se.<term>` | coefficient standard error | `co[term, "Std. Error"]` |
| `logistic.z.<term>` | Wald z | `co[term, "z value"]` |
| `logistic.p.<term>` | two-sided normal p-value | `co[term, "Pr(>|z|)"]` |
| `logistic.iterations` | IRLS iteration count | `fit$iter` |
| `logistic.neg2ll` | final −2 log-likelihood | `-2 * as.numeric(logLik(fit))` |
| `logistic.lr.stat` | likelihood-ratio statistic vs null | `lr_stat` |
| `logistic.lr.df` | likelihood-ratio df | `lr_df` |
| `logistic.lr.p` | chi-square p-value | `pchisq(lr_stat, lr_df, lower.tail = FALSE)` |
| `logistic.score.stat` | Rao score statistic vs null | `score_stat` |
| `logistic.score.df` | Rao score df | `score_df` |
| `logistic.score.p` | chi-square p-value | `pchisq(logistic.score.stat, logistic.score.df, lower.tail = FALSE)` |
| `logistic.n_used` | rows after listwise deletion | `nobs(fit)` |

Epi's displayed LOGISTIC table contains term, odds ratio, confidence limits, coefficient, standard error,
Z, p-value; then convergence, iterations, final −2 log-likelihood, cases included, and score/likelihood-ratio
tests (`EILogisticOutput.vb` lines 34–49, 70–96 and 98–130). Epi does not print an odds ratio for the intercept
(it shows `*`, lines 62–69). **Epiora divergence — owner decision** — Epiora still defines
`logistic.or.(intercept)` as `exp(beta0)` because the registry is term-uniform. Epi's test degrees of freedom
calculation includes intercept bookkeeping (`EILogisticOutput.vb` lines 24–30).
**Epiora divergence — owner decision** — Epiora instead uses the estimable-rank model-comparison df defined
above because R is the oracle. These are Task 7 compatibility notes, not tolerance issues.

## Task 3–9 implementation guardrails

- Task 3 fixtures compare against R at spec §5.3 classes (`closed_form` for linear unless measurement forces
  an owner decision, `iterative` for logistic) and against Epi Info 7 only at `ei7_display`.
- Task 4 implements design-matrix construction and Householder QR; no normal-equation shortcut.
- Task 5 implements unconditional IRLS, outcome validation/re coding, separation and non-convergence as typed
  undefined/error values; no panic and no NaN.
- Task 6 parses the full grammar options but returns `model_unsupported_option` for `MATCHVAR`, LOGISTIC
  `WEIGHTVAR`, `LINKFUNCTION=LOG` and `OUTTABLE` in v1.2. `TITLETEXT` is note-only. REGRESS/LOGISTIC stay
  `status: "planned"` in the command register until Task 6 flips them.
