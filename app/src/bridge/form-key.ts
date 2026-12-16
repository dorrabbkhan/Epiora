// ODK form-selection identity (v1.2 Task 17b fix). `xmlFormId` is
// unique only inside an ODK project, while the picker aggregates every
// project; the opaque RadioGroup value is therefore the project+form
// pair. JSON encoding avoids inventing a separator either id could contain.
import type { FormRef } from './bridge-client';

/** Composite form identity used as the radio value and pull lookup key. */
export function formKey(form: Pick<FormRef, 'id' | 'project_id'>): string {
  return JSON.stringify([form.project_id, form.id]);
}
