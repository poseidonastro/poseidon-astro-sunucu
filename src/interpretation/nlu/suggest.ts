import { isEn } from '../../i18n/locale.ts';
import type { QuestionAnalysis } from './analyze.ts';
import type { Topic } from './lexicon.ts';

/**
 * K126-B (04.12.2026): gelecek ("…acak mı", "ne zaman") ve başkasının zihni ("beni seviyor mu") soruları K23-A gereği
 * yorumlanmaz; kullanıcı çıkmaza girmesin diye sorusunun konusuna ve kişisine göre, kendi bakışından sorulmuş hazır
 * sorular önerilir. Önerilerin hepsi analizden "tamam" geçer (test: suggest.test.ts). Soru metni kullanılmaz; yalnız
 * analiz sonucu (konu, kişi) kullanılır — öneriler soru metninden parça taşımaz (K22-A).
 */

type Subject = QuestionAnalysis['subject'];

/** Kişiye göre "…ile" biçimi (zihin soruları ve ilişki önerileri için). */
const WITH: Record<Subject, string> = {
  partner: 'Sevgilimle', 'eski-partner': 'Eski sevgilimle', es: 'Eşimle', aile: 'Ailemle', 'is-ortami': 'İş arkadaşlarımla', arkadas: 'Arkadaşımla', kendisi: 'Bu kişiyle',
};

const BY_TOPIC: Record<Topic, (s: Subject) => readonly string[]> = {
  'ayrilik-barisma': (s) => s === 'eski-partner'
    ? ['Eski sevgilimle ilgili duygularımı nasıl değerlendirmeliyim?', 'Bu ayrılıkta kendi payıma düşeni nasıl görebilirim?', 'Bu ayrılıktan sonra kendime nasıl iyi gelebilirim?']
    : s === 'kendisi'
      ? ['Bu ayrılık sürecinde neye dikkat etmeliyim?', 'Barışma konusunda kendi duygularımı nasıl değerlendirebilirim?', 'Bu ayrılıktan sonra kendime nasıl iyi gelebilirim?']
      : [`${WITH[s]} barışmak için ben neye dikkat etmeliyim?`, 'Bu ayrılıkta kendi payıma düşeni nasıl görebilirim?', `${WITH[s]} iletişimi yeniden kurmak için ne yapabilirim?`],
  ask: (s) => s === 'eski-partner' ? BY_TOPIC['ayrilik-barisma'](s)
    : s === 'kendisi'
      ? ['Aşk hayatımda neye dikkat etmeliyim?', 'Yeni bir ilişkiye kendimi nasıl hazırlayabilirim?', 'İlişkilerimde hangi kalıplarımı fark etmeliyim?']
      : [`${WITH[s]} ilişkimde neye dikkat etmeliyim?`, 'İlişkimizi güçlendirmek için ben ne yapabilirim?', 'Duygularımı nasıl daha iyi ifade edebilirim?'],
  'evlilik-aile': (s) => s === 'es'
    ? ['Eşimle ilişkimde neye dikkat etmeliyim?', 'Evliliğimizi güçlendirmek için ben ne yapabilirim?', 'Eşimle iletişimimi nasıl geliştirebilirim?']
    : s === 'aile'
      ? ['Ailemle ilişkimde neye dikkat etmeliyim?', 'Ailemle iletişimimi nasıl geliştirebilirim?', 'Aile içinde kendi payıma düşeni nasıl görebilirim?']
      : ['Evlilik konusunda kendi beklentilerimi nasıl değerlendirmeliyim?', 'Evlilik kararında neye odaklanmalıyım?', 'İlişkimde neye dikkat etmeliyim?'],
  kariyer: (s) => s === 'is-ortami'
    ? ['İş yerindeki ilişkilerimde neye dikkat etmeliyim?', 'İş arkadaşlarımla iletişimimi nasıl geliştirebilirim?', 'Kariyerimde neye odaklanmalıyım?']
    : ['Kariyerimde neye odaklanmalıyım?', 'İş hayatımda hangi güçlü yanlarımı kullanabilirim?', 'İş arayışımda neye dikkat etmeliyim?'],
  para: () => ['Maddi durumumu nasıl düzenleyebilirim?', 'Para konusunda neye dikkat etmeliyim?', 'Maddi kararlarımda neye odaklanmalıyım?'],
  'kisisel-gelisim': () => ['Kendimi geliştirmek için neye odaklanmalıyım?', 'Şu an neye ihtiyacım var?', 'Hangi alışkanlıklarımı gözden geçirmeliyim?'],
  genel: () => ['Şu an hayatımda neye odaklanmalıyım?', 'Şu sıralar neye ihtiyacım var?', 'Kendime nasıl daha iyi bakabilirim?'],
};

/** Başkasının zihni sorusu: ilişki kişinin kendi bakışından. */
const mind = (s: Subject): readonly string[] => [
  `${WITH[s]} ilişkimde ben neye dikkat etmeliyim?`,
  'Bu ilişkide kendi duygularımı nasıl anlayabilirim?',
  `${WITH[s]} iletişimimi nasıl geliştirebilirim?`,
];

/** Konu önceliği: daha belirgin konu önce ("sevgilimle barışacak mıyım" → barışma, aşk değil). */
const PRIORITY: readonly Topic[] = ['ayrilik-barisma', 'evlilik-aile', 'kariyer', 'para', 'ask', 'kisisel-gelisim', 'genel'];

/** İngilizce sürüm: aynı yapı, kişi öbeği "with …". */
const WITH_EN: Record<Subject, string> = {
  partner: 'my partner', 'eski-partner': 'my ex', es: 'my spouse', aile: 'my family', 'is-ortami': 'my coworkers', arkadas: 'my friend', kendisi: 'this person',
};
const BY_TOPIC_EN: Record<Topic, (s: Subject) => readonly string[]> = {
  'ayrilik-barisma': (s) => s === 'eski-partner'
    ? ['How can I make sense of my feelings about my ex?', 'How can I see my own part in this breakup?', 'How can I take care of myself after this breakup?']
    : s === 'kendisi'
      ? ['What should I pay attention to during this breakup?', 'How can I understand my own feelings about reconciliation?', 'How can I take care of myself after this breakup?']
      : [`What should I pay attention to if I want to reconcile with ${WITH_EN[s]}?`, 'How can I see my own part in this breakup?', `What can I do to rebuild communication with ${WITH_EN[s]}?`],
  ask: (s) => s === 'eski-partner' ? BY_TOPIC_EN['ayrilik-barisma'](s)
    : s === 'kendisi'
      ? ['What should I pay attention to in my love life?', 'How can I prepare myself for a new relationship?', 'Which patterns should I notice in my relationships?']
      : [`What should I pay attention to in my relationship with ${WITH_EN[s]}?`, 'What can I do to strengthen our relationship?', 'How can I express my feelings better?'],
  'evlilik-aile': (s) => s === 'es'
    ? ['What should I pay attention to in my relationship with my spouse?', 'What can I do to strengthen our marriage?', 'How can I improve communication with my spouse?']
    : s === 'aile'
      ? ['What should I pay attention to in my relationship with my family?', 'How can I improve communication with my family?', 'How can I see my own part in family matters?']
      : ['How can I make sense of my own expectations about marriage?', 'What should I focus on when thinking about marriage?', 'What should I pay attention to in my relationship?'],
  kariyer: (s) => s === 'is-ortami'
    ? ['What should I pay attention to in my relationships at work?', 'How can I improve communication with my coworkers?', 'What should I focus on in my career?']
    : ['What should I focus on in my career?', 'Which of my strengths can I use at work?', 'What should I pay attention to in my job search?'],
  para: () => ['How can I get my finances in order?', 'What should I pay attention to with money?', 'What should I focus on in my financial decisions?'],
  'kisisel-gelisim': () => ['What should I focus on to grow as a person?', 'What do I need right now?', 'Which of my habits should I take a fresh look at?'],
  genel: () => ['What should I focus on in my life right now?', 'What do I need these days?', 'How can I take better care of myself?'],
};
const mindEn = (s: Subject): readonly string[] => [
  `What should I pay attention to in my relationship with ${WITH_EN[s]}?`,
  'How can I understand my own feelings in this relationship?',
  `How can I improve communication with ${WITH_EN[s]}?`,
];

/** Önerilen sorular (en çok üç). Yalnız gelecek ve başkasının zihni soruları için; diğer durumlarda boş. */
export function suggestQuestions(a: QuestionAnalysis): readonly string[] {
  if (a.status !== 'aciklama' || (a.clarify !== 'kehanet' && a.clarify !== 'zihin')) return [];
  if (a.clarify === 'zihin') return isEn() ? mindEn(a.subject) : mind(a.subject);
  const topic = PRIORITY.find((t) => a.topics.some((x) => x.topic === t)) ?? 'genel';
  return (isEn() ? BY_TOPIC_EN : BY_TOPIC)[topic](a.subject);
}

/** Önerilen sorularla birlikte gösterilecek konu düğmeleri: sorudan çıkan konular (öncelik sırasıyla); yoksa hepsi. */
export function suggestTopics(a: QuestionAnalysis, all: readonly Topic[]): readonly Topic[] {
  const found = PRIORITY.filter((t) => t !== 'genel' && a.topics.some((x) => x.topic === t));
  return found.length ? found : all;
}
