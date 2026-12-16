# REGRESS and LOGISTIC method notes (v1.2 Task 2)

**Status:** owner-reviewed Task 2 contract. The v1.2 Task 7 measurement notes and display/reporting
recommendations below are pending owner review; until then they do not change this contract. R remains the
numeric oracle; Epi Info 7 is the compatibility reference.

## Sources read

Epi Info 7 Community Edition, commit `4cd353c62c40b78d9d1f013b0f5a2bb685a5fca6` (Apache-2.0, decision D2):

- `Epi.Core.Interpreter/grammar/EpiInfo.Analysis.Grammar.grm` — LOGISTIC syntax lines 727–747, terms lines
  749–751, REGRESS syntax line 877, OUTTABLE key list lines 1220–1223.
- `Epi.Core.Interpreter/Rules/Rule_LinearRegression.cs` — REGRESS parse and option extraction, especially
  lines 26–44, 153–173, 212–251 and 258–317.
- `Epi.Core.Interpreter/Rules/Rule_LogisticRegression.cs` — LOGISTIC parse and option extraction, especially
  lines 28–42, 96–129, 131–223 and 231–430.
- `Epi.Core.Interpreter/AnalysisStatisticExecuteHost.cs` — Epi form-field to plugin data-type mapping used
  for Yes/No outcomes, especially lines 130–175.
- `Epi.Analysis.Statistics/LogisticRegression.cs` — dispatch of ordinary versus log-binomial logistic
  execution, especially lines 38–48.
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
| `PVALUE=p` | yes | yes | Confidence level for coefficient confidence limits; see “PVALUE”. |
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

Term values are the underlying values in deterministic scalar form, not display labels: integers in decimal;
reals in shortest round-trip form (`ryu`, the dataset-CSV spelling); text as its exact UTF-8 contents;
booleans `TRUE`/`FALSE`; dates `YYYY-MM-DD`; times `hh:mm:ss`; datetimes `YYYY-MM-DD hh:mm:ss`. The
intercept is `(intercept)` even though Epi Info displays `CONSTANT` (`EILinearRegression.vb` line 1208;
`EILogisticRegression.vb` line 1138).

## Design matrix and coding

**Measured pinned behaviour.** Parentheses force a term to be discrete
(`Rule_LinearRegression.cs` lines 212–227; `Rule_LogisticRegression.cs` lines 148–180). In LOGISTIC a bare
(“unsorted”) term is also marked discrete when its type is `System.String` or it has at most two distinct
non-empty values in the current table (`EILogisticRegression.vb` lines 691–713 and 874–888). In REGRESS a
bare term is marked discrete when its .NET type is `System.Byte` (`EILinearRegression.vb` lines 1042–1055);
separately, the dummy builder converts a non-discrete term to continuous only when every distinct level
parses as numeric (`EIDummyVariables.vb` lines 194–266 and 388–459). Epi obtains distinct levels through
`DataTable.Select(..., "[x] ASC")` and uses the first non-missing level as the base/reference
(`EIDummyVariables.vb` lines 194–250 and 388–445). Interactions are the Cartesian product of factor columns;
the recursion moves left-to-right, so the first factor varies slowest and the last factor fastest
(`EIDummyVariables.vb` lines 27–65).

**v1.2 Epiora rule.** This is the normative classification Task 4 implements:

1. **Continuous or categorical.** `(x)` is always categorical. Bare Text and Boolean terms are categorical.
   Bare Integer, Real, Date, Time and DateTime terms are continuous. Epiora does not infer categorical-ness
   from the number of observed values. **Epiora divergence — owner decision** — the pinned data-dependent
   promotions are not copied: neither LOGISTIC's at-most-two-distinct-value rule nor REGRESS's `System.Byte`
   rule. Epiora's normalized types do not retain byte width, so a numeric categorical predictor is written
   `(x)`. Numeric-looking text also stays categorical rather than possibly becoming continuous through the
   pinned REGRESS numeric-parse fallback.
2. **Reference level.** For each categorical term, collect distinct non-missing values in the rows surviving
   listwise deletion and sort by type, never by locale or collation: Integer/Real numerically ascending
   (`-0.0` equals `0.0`); Date/Time/DateTime chronologically ascending; Boolean `FALSE` before `TRUE`; Text
   by byte-wise UTF-8 lexicographic order. The first level is the reference; every remaining level creates
   one dummy in that same order. **Epiora divergence — owner decision** — the pinned source delegates
   ordering to .NET `DataTable` ascending order rather than this explicit byte-wise text rule.
3. **Boolean/dichotomous predictors.** Under the ordering above, zero/false/no is the reference and
   one/true/yes is the non-reference dummy. Epi Yes/No fields are stored as 1 = Yes and 0 = No.
4. **Interactions.** Write factors in command order. A continuous factor contributes one column; a
   categorical factor contributes its non-reference dummy columns in the order of item 2. The interaction is
   their Cartesian product, with the first factor varying slowest and the last factor fastest. The registry
   name concatenates the factor spellings in command order: a continuous factor is `<var>`, a categorical
   factor is `<var>=<level>`, and `*` joins them without spaces. Examples:
   - continuous×continuous: `age*income` → one column, `age*income`;
   - continuous×categorical: continuous `x` and categorical `a` with ordered levels `a` (reference), `b`,
     `c`: `x*a` → `x*a=b`, then `x*a=c` (if written `a*x`, the names are `a=b*x`, then `a=c*x`);
   - categorical×categorical: categorical `a` as above and categorical `z` with ordered levels `0`
     (reference), `1`, `2`: `a*z` → `a=b*z=1`, `a=b*z=2`, `a=c*z=1`, `a=c*z=2`.
5. **Intercept.** Present by default and omitted by `NOINTERCEPT`
   (`Rule_LinearRegression.cs` lines 156–163; `Rule_LogisticRegression.cs` lines 109–118).
6. **Weights.** The measured pinned REGRESS behaviour is frequency-style weighting: the outcome and every
   design value in a row are multiplied by `sqrt(weight)`, missing weights exclude the row and non-positive
   weights are rejected (`EILinearRegression.vb` lines 115–162 and 1239–1248). Separately, `lintrowCount`
   is declared as an `Integer` (`EILinearRegression.vb` line 113). The weighted branch adds each row weight
   into that integer accumulator (lines 121–128), and the resulting integer drives the residual degrees of
   freedom at line 235. The df driver is therefore an integer-coerced weight count, not the real-valued sum
   of weights: fractional positive weights cannot contribute a fractional value to the df because each
   addition is coerced back into the integer accumulator, and a plain `sum(w_used)` reproduces the pinned df
   only for integer-valued frequency weights.
   R's `lm(..., weights = w)` uses the same row transformation and therefore the same weighted
   coefficient/residual sum-of-squares problem, but its residual degrees of freedom come from the number of
   nonzero-weight rows, not the integer-coerced weight count. Consequently the coefficient estimates and
   residual SS share the same weighted problem, while residual MS, coefficient standard errors, t statistics
   and p-values, confidence limits through their standard errors and residual df, F and its p-value,
   residual/total ANOVA degrees of freedom and total MS differ when weights are not all 1.
   **Epiora divergence — owner decision** — the v1.2 rule is R WLS, matching Task 4's
   `weights_match_r_wls`: keep positive-weight validation, but use R's nonzero-row residual df for
   inference. For comparison, the Epi-style df alternative is expressed from the same fitted R object as
   (`fit`, `w_used`, `s` and `conf_level` are the variables defined in the REGRESS output expressions
   below). Its `sum(w_used)` form is exact only for integer-valued frequency weights; fractional weights
   would first need the pinned row-by-row `Integer` coercion described above:

   ```r
   r_df <- df.residual(fit)
   epi_resid_df <- sum(w_used) - fit$rank
   df_scale <- r_df / epi_resid_df
   vcov_epi <- vcov(fit) * df_scale
   se_epi <- sqrt(diag(vcov_epi))
   t_epi <- coef(fit) / se_epi
   t_p_epi <- 2 * pt(abs(t_epi), epi_resid_df, lower.tail = FALSE)
   f_epi <- s$fstatistic[["value"]] * df_scale
   f_p_epi <- pf(f_epi, s$fstatistic[["numdf"]], epi_resid_df, lower.tail = FALSE)
   epi_total_df <- sum(w_used) - as.integer("(Intercept)" %in% names(coef(fit)))
   tcrit <- qt((1 + conf_level) / 2, epi_resid_df)
   ci_epi <- cbind(coef(fit) - tcrit * se_epi, coef(fit) + tcrit * se_epi)
   ```

   LOGISTIC weights are outside v1.2 scope.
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

Measured pinned behaviour: the outcome loader rejects missing and string outcomes, and normalises a Boolean
true value of -1 to 1 (`EILogisticRegression.vb` lines 1160–1175). In the likelihood, exactly zero is the
control contribution and every non-zero outcome is the event contribution (`EILogisticRegression.vb` lines
1469–1473). The separate intercept-start case count increments only when the outcome equals 1
(`EILogisticRegression.vb` lines 1637–1644). Therefore the pinned open-source statistic has no explicit 1/2
recode: in a numeric 1/2 outcome, both 1 and 2 enter the likelihood as events, while the 2 rows are counted
in `nrecs` but not in `ncases` for the intercept start and no-cases/no-controls checks.

The v1.2 Epiora proposal recodes the accepted two-level forms to event 1 and non-event 0 before fitting:

| Input form | Event (`y=1`) | Non-event (`y=0`) | Source/scope |
|---|---|---|---|
| Yes/No field | Yes, stored 1 | No, stored 0 | CDC user guide; `AnalysisStatisticExecuteHost.cs` lines 155–158 maps the field to Boolean. |
| Boolean TRUE/FALSE | TRUE | FALSE | Same Boolean normalisation as the pinned loader. |
| numeric 0/1 | 1 | 0 | CDC Visual Dashboard text and the pinned zero/non-zero likelihood split. |
| numeric 1/2 | 1 | 2 | **Epiora divergence — owner decision** — recode 1 → 1 and 2 → 0 before IRLS, despite the pinned source behaviour measured above. This proposal is the contract for Task 5's `yes_no_and_one_two_outcomes_code_as_epi_info` unless the owner rejects it. |
| anything else or three or more levels | — | — | Not a v1.2 unconditional logistic outcome; typed `model_unsupported_option` (or `invalid_input` before modelling if the value type is non-numeric/non-Boolean). Never silently choose an event. |

Epi reports “no cases” and “no controls” as errors in its first-likelihood setup
(`EILogisticRegression.vb` lines 1655–1675); Epiora's exact typed result is defined in the next section.

## Too few cases

`estimable_rank` is the rank of the complete-case design matrix after the QR pivot/drop rule below, including
the intercept column when present. `residual_df` means rows available for fitting minus `estimable_rank`.

- **REGRESS:** under the proposed R-WLS weight rule, rows available for fitting are the `n_used` complete
  rows because accepted weights are positive. If `n_used <= estimable_rank` — equivalently
  `residual_df <= 0` — return the typed error `model_too_few_cases` before fitting. The Epi-style
  weight-df rule above would instead compare its integer-coerced weight count with `estimable_rank`;
  `sum(w_used) <= estimable_rank` is the equivalent R expression only for integer-valued frequency
  weights.
- **LOGISTIC:** after outcome recoding, let `events = sum(y)` and `non_events = n_used - events`. Return
  `model_too_few_cases` before IRLS when `events = 0`, when `non_events = 0`, or when
  `n_used <= estimable_rank` — equivalently `residual_df <= 0`. The first two conditions are the typed form
  of Epi's “no cases”/“no controls” errors.

`model_too_few_cases` is a hard typed error, not a fitted result with `Undefined` statistics. Because no
model is fit, the run reports none of that command's registry outputs: no coefficient-family rows, no REGRESS
ANOVA/R²/F rows, and no LOGISTIC iteration, −2 log-likelihood, LR/score or `n_used` rows. Aliased and
separation reasons are not assigned in this path.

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
is 0.95. REGRESS coefficient confidence limits use the t distribution with the residual degrees of freedom;
the R oracle is `confint(lm_fit, level = conf)` (`confint.lm`). This matches Epi Info 7's t interval form
and R, while still honouring the normalised `PVALUE` instead of pinned Epi's hard-coded 95% critical value.
LOGISTIC coefficient confidence limits remain z/Wald; the R oracle is `confint.default` for the `glm` fit:

```r
ci <- confint(fit, level = conf_level)          # REGRESS / lm: t, residual df
ci <- confint.default(fit, level = conf_level)  # LOGISTIC / glm: z/Wald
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
  reported when finite: the first two describe the finite stopped fit — exactly the triggering `beta_new`
  and `ll_new` returned at that update by the `epiora_irls` reference below — the LR/score rows are global
  tests computed with the rank-aware formulas below, and `n_used` is the post-listwise-deletion row count.
  Separation alone does not make those outputs undefined. The run carries the typed `model_separation` note.
  Epi has no such separation attribution and instead surfaces matrix-tolerance/non-convergence paths
  (`EIMatrix.vb` lines 664–693).

## Output contract and R expressions

In these expressions `fit` is the fitted R model, `co <- coef(summary(fit))`, `conf_level` is the
normalised `PVALUE`, and all data are after the same listwise deletion. `<terms>` means the R formula
assembled to produce the same design columns and reference levels specified above (`factor()`/interaction
terms as needed). In the tables, `term` means the R coefficient-label corresponding to Epiora's canonical
registry term; fixture generation must record that explicit mapping in `r.call` because R's native labels
(`factor(x)a` and similar) differ from `<var>=<level>`.

### REGRESS

```r
fit <- lm(y ~ <terms>, data = df, na.action = na.omit)               # or y ~ 0 + <terms>
fit <- lm(y ~ <terms>, data = df, weights = w, na.action = na.omit)  # with WEIGHTVAR
co <- coef(summary(fit))
ci <- confint(fit, level = conf_level)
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
| `regress.ci_lower.<term>` | t-based lower confidence limit | `ci[term, 1]` |
| `regress.ci_upper.<term>` | t-based upper confidence limit | `ci[term, 2]` |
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

# R keeps NA coefficients for pivot-dropped aliased terms.
estimable_coef <- !is.na(coef(fit))                       # sum(estimable_coef) == fit$rank
xmat_full <- model.matrix(fit)
estimable_cols <- sort(fit$qr$pivot[seq_len(fit$rank)])   # pivot-selected estimable columns
xmat <- xmat_full[, estimable_cols, drop = FALSE]         # aliased columns dropped

# Outcome vector and null probabilities. For an intercept model the intercept-only MLE is the
# observed event proportion; for NOINTERCEPT the null is zero coefficients, hence fixed p = 0.5.
yv <- model.response(model.frame(fit))
n_used <- nobs(fit)
events <- sum(yv == 1)
p0 <- if (has_intercept) {
  rep(events / n_used, n_used)
} else {
  rep(0.5, n_used)
}
null_loglik <- sum(dbinom(yv, size = 1, prob = p0, log = TRUE))
null_neg2ll <- -2 * null_loglik

# Rao score statistic against the same null, using only estimable columns.
u <- colSums(xmat * (yv - p0))
info <- crossprod(xmat, xmat * p0 * (1 - p0))
score_stat <- drop(crossprod(u, solve(info, u)))
score_df <- fit$rank - as.integer(has_intercept)

# Reference implementation for logistic.iterations and for the fitted likelihood used by
# logistic.neg2ll and logistic.lr.stat: Epiora's IRLS rule, not R glm's different epsilon/maxit path.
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
irls <- epiora_irls(xmat, yv)
neg2ll <- -2 * irls$loglik
lr_stat <- null_neg2ll - neg2ll
lr_df <- fit$rank - as.integer(has_intercept)
```

`fit$rank` is the estimable rank of the fitted design. In a rank-deficient fit R retains `NA` coefficients
for aliased terms, so `length(coef(fit))` and `ncol(model.matrix(fit))` count dropped columns and must not be
used for global-test degrees of freedom. `fit$qr$pivot` is the pivot order; its first `fit$rank` entries are
the estimable columns and its remaining entries are the pivot-selected aliased columns. The score statistic
above drops those aliased columns before forming the score vector and information matrix, so the matrix is
invertible for the positive null probabilities used here. Both LR and score df are the estimable rank minus
one intercept dimension for an intercept model, or the estimable rank for a `NOINTERCEPT` model. For a
full-rank intercept model this manual Rao expression is the same test as `anova(fit0, fit, test = "Rao")`
when `fit0` is the intercept-only `glm`; the manual expression is the contract because it remains defined
for pivot-selected rank deficiency and for the fixed-zero null.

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
| `logistic.iterations` | Epiora-rule IRLS iteration count | `irls$iterations` |
| `logistic.neg2ll` | final −2 log-likelihood | `neg2ll` |
| `logistic.lr.stat` | likelihood-ratio statistic vs null | `lr_stat` |
| `logistic.lr.df` | likelihood-ratio df | `lr_df` |
| `logistic.lr.p` | chi-square p-value | `pchisq(lr_stat, lr_df, lower.tail = FALSE)` |
| `logistic.score.stat` | Rao score statistic vs null | `score_stat` |
| `logistic.score.df` | Rao score df | `score_df` |
| `logistic.score.p` | chi-square p-value | `pchisq(score_stat, score_df, lower.tail = FALSE)` |
| `logistic.n_used` | rows after listwise deletion | `nobs(fit)` |

`fit$iter` is deliberately not the iteration oracle: R `glm` uses its own convergence criterion and defaults,
while `epiora_irls` applies the v1.2 start, update, separation and convergence rules above. The fixture stores
the integer `irls$iterations`. `irls$loglik` is the log-likelihood evaluated at the coefficient vector produced
by exactly the iteration that integer reports: the triggering separation update, the update satisfying the
convergence criterion, or the 15th update for `not_converged`. `logistic.neg2ll` is exactly
`-2 * irls$loglik`; `logistic.lr.stat` subtracts that value from `null_neg2ll`, the −2 log-likelihood of the
same Bernoulli null model. For binary 0/1 outcomes the saturated log-likelihood is zero, so this −2
log-likelihood is the binomial deviance. Thus separated corpus cases have one deterministic R reference —
`epiora_irls` plus the analytic null likelihood — for iterations, `neg2ll` and the LR test, rather than a
mixture with `glm`'s `logLik`/`deviance`. These likelihood-family statistics and their p-values are logistic
outputs compared at the spec §5.3 `iterative` tolerance class (1e-6). Coefficient-family statistics use the
`glm` expressions above only for converged corpus cases; in separated fits they are undefined as described
above.

Epi's displayed LOGISTIC table contains term, odds ratio, confidence limits, coefficient, standard error,
Z, p-value; then convergence, iterations, final −2 log-likelihood, cases included, and score/likelihood-ratio
tests (`EILogisticOutput.vb` lines 34–49, 70–96 and 98–130). Epi does not print an odds ratio for the intercept
(it shows `*`, lines 62–69). **Epiora divergence — owner decision** — Epiora still defines
`logistic.or.(intercept)` as `exp(beta0)` because the registry is term-uniform. Epi's test degrees of freedom
calculation includes intercept bookkeeping (`EILogisticOutput.vb` lines 24–30).
**Epiora divergence — owner decision** — Epiora instead uses the estimable-rank model-comparison df defined
above because R is the oracle. These are Task 7 compatibility notes, not tolerance issues.

## Task 7 measured Epi/R differences and display contract (owner review)

The complete owner-review evidence table and options are in `docs/decisions.md` under
`### v1.2 Task 7 — regression method choices`. This section records the method meaning of that measurement
and the display/reporting contract that applies if the owner accepts the recommendations. It is not a code,
fixture or tolerance change.

### Measurement

Because Task 6's committed comparison runner was still in parallel review, Task 7 measured the engine with a
temporary, uncommitted scratch integration test. Its full source, exact command and output are pasted in the
Task 7 PR body. The replay used the same raw `.mdb` tables as the reference programs through `epiora-mdb`
and `epiora-legacy::decode_batch`, with the v1.1 raw-read typing. Its output reports six replayed model
commands and 148 Epi-display comparisons: every REGRESS command summary reports zero mismatches, while the
two LOGISTIC commands report eight and seven mismatches. It also reports 21 `fixtures/model` cases: 576
result values = 535 numeric R-oracle comparisons + 41 undefined-reason comparisons, plus 3 typed-error
cases, with zero mismatches. Nine Epi per-term `regress.f_test` pins were compared as the square of Epiora's
`regress.t` value; that is a representation mapping, not a separate model statistic.

The only Epi-display failures are in the LOGISTIC coefficient/Wald family: coefficients, one standard error,
Wald z statistics, odds ratios and Wald odds-ratio limits. No failure is in iterations, −2 log-likelihood,
LR/score rows, cases included or p-values. This pattern is consistent with the pinned-source convergence
behaviour documented above: Epi leaves the small-improvement branch with the prior coefficient vector,
whereas Epiora's coefficient family follows the converged R `glm` path. These rows are documented method
differences. They are not a basis for widening tolerances or editing fixtures.

### Display and migration-report notes

- **Dummy reference level:** keep the explicit type-only coding and deterministic reference ordering above.
  In the raw `.mdb` replay a legacy YesNo predictor is an integer 0/1 column, so a bare predictor is
  continuous in Epiora even when Epi labels the equivalent binary row `<var>=TRUE`. The continuous 0/1
  column and one-binary-dummy column are numerically identical, but the migration report must show the
  spelling/coding note rather than silently equating the keys. In the app, categorical labels use canonical
  `x=level` spellings and identify the reference level; a bare binary numeric predictor is labelled
  continuous with a note that `(x)` requests categorical coding.
- **Aliased terms:** keep R-style pivot-drop. The app keeps the aliased term visible with the reason
  `aliased` in coefficient-family cells; the migration report distinguishes Epi's matrix-tolerance error
  from Epiora's partial estimable fit as a method difference.
- **Separation output:** keep the explicit `separation` undefined reason for every non-aliased
  coefficient-family cell. The app presents it as a warning/reason rather than a number, while iterations,
  likelihood, LR/score and cases are labelled as diagnostics of the stopped fit. The migration report does
  not count intentional undefined separation cells as missing output.
- **Convergence:** keep R-converged coefficient-family estimates together with Epiora's strict
  iteration/likelihood rule. The app labels the coefficient table as R-method converged estimates and labels
  the iteration count as Epiora's IRLS rule; the migration report attributes the measured coefficient/Wald
  differences to the convergence method and shows both values.
- **Score test:** keep the rank-aware Rao score statistic and estimable-rank df. The app labels it `Score
  test (Rao)` and names the null; the migration report treats rank-deficiency df differences as part of the
  aliasing method choice.
- **Wald versus profile limits:** keep Wald logistic confidence limits as the single v1.2 interval output.
  The app labels them `Wald`; no profile-likelihood interval is silently substituted. Epi's extreme upper
  display clip is not copied. Profile-likelihood intervals may be proposed later only as separately labelled
  additive output.

Task 6's committed `ei7_comparison` test re-checks the measured mismatch list once that parallel branch
merges.

## Task 3–9 implementation guardrails

- Task 3 fixtures compare against R at spec §5.3 classes (`closed_form` for linear unless measurement forces
  an owner decision, `iterative` for logistic) and against Epi Info 7 only at `ei7_display`.
- Task 4 implements design-matrix construction and Householder QR; no normal-equation shortcut.
- Task 5 implements unconditional IRLS, outcome validation/re coding, separation and non-convergence as typed
  undefined/error values; no panic and no NaN.
- Task 6 parses the full grammar options but returns `model_unsupported_option` for `MATCHVAR`, LOGISTIC
  `WEIGHTVAR`, `LINKFUNCTION=LOG` and `OUTTABLE` in v1.2. `TITLETEXT` is note-only. REGRESS/LOGISTIC stay
  `status: "planned"` in the command register until Task 6 flips them.
