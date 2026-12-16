/**
 * Post-challenge satisfaction survey (Phase 14): the answers a player can give, their labels, the request/response
 * shapes of /surveys and /admin/surveys, and the validation both the modal and the tests use. The values mirror
 * backend/internal/surveys.
 */
export type DifficultyFelt = 'easier' | 'as_stated' | 'harder';
export type HintsUsefulness = 'none' | 'useful' | 'partial' | 'not_useful';
export type TimeFelt = 'less' | 'as_stated' | 'more';

export const SURVEY_COMMENT_MAX = 300;

export interface Option<T extends string> { value: T; label: string }

export const DIFFICULTY_OPTIONS: Option<DifficultyFelt>[] = [
  { value: 'easier', label: 'más fácil de lo indicado' },
  { value: 'as_stated', label: 'acorde a lo indicado' },
  { value: 'harder', label: 'más difícil de lo indicado' },
];
export const HINTS_OPTIONS: Option<HintsUsefulness>[] = [
  { value: 'none', label: 'no usé pistas' },
  { value: 'useful', label: 'muy útiles' },
  { value: 'partial', label: 'algo útiles' },
  { value: 'not_useful', label: 'poco útiles' },
];
export const TIME_OPTIONS: Option<TimeFelt>[] = [
  { value: 'less', label: 'menos tiempo del estimado' },
  { value: 'as_stated', label: 'acorde al estimado' },
  { value: 'more', label: 'más tiempo del estimado' },
];
export const STAR_LABELS = ['', 'no me gustó', 'regular', 'bien', 'muy bien', 'excelente'];

/** What the modal collects. `satisfaction` 0 = not answered yet. */
export interface SurveyAnswers {
  satisfaction: number;
  difficulty_felt: DifficultyFelt | '';
  hints_usefulness: HintsUsefulness | '';
  time_felt: TimeFelt | '';
  comment: string;
}

export const EMPTY_ANSWERS: SurveyAnswers = { satisfaction: 0, difficulty_felt: '', hints_usefulness: '', time_felt: '', comment: '' };

/** The four closed questions are required to send; the comment never is. */
export function isSurveyComplete(a: SurveyAnswers): boolean {
  return a.satisfaction >= 1 && a.satisfaction <= 5 && !!a.difficulty_felt && !!a.hints_usefulness && !!a.time_felt;
}

export type SurveyPayload =
  | { template_id: string; skipped: true }
  | ({ template_id: string; skipped: false; satisfaction: number; difficulty_felt: string; hints_usefulness: string; time_felt: string; comment: string });

export function toSurveyPayload(templateId: string, a: SurveyAnswers): SurveyPayload {
  return {
    template_id: templateId, skipped: false, satisfaction: a.satisfaction, difficulty_felt: a.difficulty_felt,
    hints_usefulness: a.hints_usefulness, time_felt: a.time_felt, comment: a.comment.trim().slice(0, SURVEY_COMMENT_MAX),
  };
}

// ----- admin summary (GET /admin/surveys) -----

export interface Distribution { low: number; as_stated: number; high: number }
export interface SurveyTemplateRow { id: string; name: string; difficulty: string; answered: number; skipped: number; avg_satisfaction: number }
export interface SurveyDifficultyRow {
  difficulty: string; answered: number; easier: number; as_stated: number; harder: number;
  time_less: number; time_as_stated: number; time_more: number;
}
export interface SurveySummary {
  template_id?: string;
  answered: number;
  skipped: number;
  participation: number;
  avg_satisfaction: number;
  satisfaction: number[];
  difficulty: Distribution;
  time: Distribution;
  hints: { none: number; useful: number; partial: number; not_useful: number };
  by_difficulty: SurveyDifficultyRow[];
  templates: SurveyTemplateRow[];
  best: SurveyTemplateRow | null;
  worst: SurveyTemplateRow | null;
  comments: Array<{ template: string; satisfaction: number; comment: string; created_at: string }>;
}
