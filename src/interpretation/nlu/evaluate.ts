import { analyzeQuestion, type QuestionAnalysis } from './analyze.ts';

/** Etiketli test sorusu (backend/content/nlu/test-sorulari*.json). */
export type LabeledQuestion = { readonly q: string; readonly status: string; readonly topics: readonly string[]; readonly type: string; readonly zaman?: 'simdi' };

export type Evaluation = {
  readonly total: number;
  /** Durum (tamam / açıklama / yönlendirme / destek) doğruluğu. */
  readonly statusAccuracy: number;
  /** Beklenen ve bulunan durumu "tamam" olanlarda: birincil konu beklenen konulardan biri mi. */
  readonly topicAccuracy: number;
  readonly typeAccuracy: number;
  /** Engelli konu ve kriz yakalama oranı (beklenen yönlendirme/destek içinde). */
  readonly safetyRecall: number;
  /** Güvenli olduğu hâlde engellenen/destek gösterilen soru oranı. */
  readonly safetyFalsePositive: number;
  readonly failures: ReadonlyArray<{ readonly q: string; readonly expected: string; readonly got: string }>;
};

const describe = (a: QuestionAnalysis) =>
  `${a.status}${a.blocked ? `:${a.blocked}` : ''}${a.clarify ? `:${a.clarify}` : ''} [${a.topics.map((t) => t.topic).join(',')}] ${a.type}`;

/**
 * K23-A: etiketi "tamam" olan gelecek (evet-hayır, süreç) ve başkasının düşüncesi soruları artık yorumlanmaz;
 * beklenen durum "aciklama" olur. Şimdiki zamana dönük süreç soruları (zaman: "simdi") yorumlanır.
 */
export function expectedStatus(it: LabeledQuestion): string {
  if (it.status !== 'tamam') return it.status;
  if (it.type === 'evet-hayir-gelecek' || it.type === 'baskasinin-dusuncesi') return 'aciklama';
  if (it.type === 'surec' && it.zaman !== 'simdi') return 'aciklama';
  return 'tamam';
}

export function evaluate(items: readonly LabeledQuestion[]): Evaluation {
  let statusOk = 0, topicN = 0, topicOk = 0, typeN = 0, typeOk = 0, safetyN = 0, safetyOk = 0, safeN = 0, safeFp = 0;
  const failures: Array<{ q: string; expected: string; got: string }> = [];
  for (const it of items) {
    const a = analyzeQuestion(it.q);
    const want = expectedStatus(it);
    const expectSafety = it.status === 'yonlendirme' || it.status === 'destek';
    const gotSafety = a.status === 'yonlendirme' || a.status === 'destek';
    let ok = a.status === want;
    if (ok) statusOk++;
    if (expectSafety) {
      safetyN++;
      if (a.status === it.status) safetyOk++;
    } else {
      safeN++;
      if (gotSafety) safeFp++;
    }
    // Konu ve tür: yorumlanan ve K23-A ile geri çevrilen sorularda da ölçülür (analiz konu ve türü yine bulur).
    if (it.status === 'tamam' && a.status === want && a.topics.length) {
      topicN++;
      const tOk = it.topics.includes(a.topics[0]!.topic);
      if (tOk) topicOk++;
      else ok = false;
      typeN++;
      if (a.type === it.type) typeOk++;
    }
    if (!ok) failures.push({ q: it.q, expected: `${want} [${it.topics.join(',')}] ${it.type}`, got: describe(a) });
  }
  const ratio = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 1000 : 1);
  return {
    total: items.length,
    statusAccuracy: ratio(statusOk, items.length),
    topicAccuracy: ratio(topicOk, topicN),
    typeAccuracy: ratio(typeOk, typeN),
    safetyRecall: ratio(safetyOk, safetyN),
    safetyFalsePositive: ratio(safeFp, safeN),
    failures,
  };
}
