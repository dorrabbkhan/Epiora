//! Regression model support (v1.2 spec §5): design-matrix
//! construction, QR linear regression and, in Task 5, IRLS logistic
//! regression.

mod coding;
mod design;
pub(crate) mod irls;
mod linear;
mod logistic;
pub(crate) mod qr;

pub use design::{design, Design, ModelSpec, Term};
pub use linear::{linear, LinearAnova, LinearAnovaRow, LinearResult};
pub use logistic::{logistic, LogisticResult, LogisticTest};
