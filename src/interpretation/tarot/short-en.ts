/**
 * Kısa okumanın İngilizce şablonları (İngilizce sürüm, 22.12.2026). short.ts'teki Türkçe tablolarla aynı anahtarlar ve aynı
 * dizi uzunlukları: okuma içindeki sabit çeşit seçimi (pick) iki dilde aynı biçimde çalışır. Türkçe yolda bu dosya okunmaz.
 *
 * Kalıp: Türkçe "{p} ile gelen {pk}" → "the {pk} that {p} brings" (kart adından önce "the" yazılmaz; küçük arkana artikeli
 * polishEn ile gelir). Türkçe "{Topic} konusunda …" → "When it comes to {topic}, …" (karar sorusunda dropTopic bunu tanır).
 */

type ModeEn = 'genel' | 'evet' | 'karar' | 'nasil';
type ToneEn = 'destek' | 'kosul' | 'temkin';
type Tri = readonly [readonly string[], readonly string[], readonly string[]];

/** Türkçe "{p} ile gelen {pk}" öbeğinin İngilizce karşılığı (kısa cevapta yineleme denetimi). */
export const PHRASE_P = 'the {pk} that {p} brings';
export const PHRASE_N = 'the {nk} that {n} brings';
/** Konu öbeğiyle açılan cümle başı ("{Topic} konusunda "). */
export const TOPIC_LEAD = 'When it comes to {topic}, ';
export const TOPIC_MID = 'when it comes to {topic}';
/** Alt odak ayırıcısı (question-link.ts: "your work life, especially your wish for change"). */
export const ODAK_SEP = ', especially ';

export const A: Record<ModeEn, Record<ToneEn, Tri>> = {
  genel: {
    destek: [[
      'When it comes to {topic}, the overall tone of the cards is positive; the clearest theme is {pk}, and {p} carries it most.',
      'When it comes to {topic}, the theme that stands out is {pk}; {p} carries this theme most strongly.',
      'In this question, the weight of the cards is on the positive side; the {pk} that {p} brings looks like the clearest support for {topic}.',
      'The {pk} that {p} brings is the strongest and most positive voice in this reading when it comes to {topic}.',
      'The overall mood of the spread looks favorable for {topic}; the {pk} that {p} brings shapes this mood most.',
    ], [
      '{N}, on the other hand, points to where you may want to be careful around {nk}.',
      'The side that asks for attention is the {nk} that {n} brings.',
      'The side not to overlook is the {nk} that shows up with {n}.',
    ], []],
    kosul: [[
      'When it comes to {topic}, the cards draw a mixed picture: the {pk} that {p} brings offers support, while the {nk} that {n} brings stands out as the challenging side.',
      'When it comes to {topic}, the {pk} that {p} brings stands on one side, and the {nk} that {n} brings on the other.',
      'When it comes to {topic}, two separate voices can be heard: the {pk} that {p} brings calls one way, and the {nk} that {n} brings calls another.',
      'The {pk} that {p} brings and the {nk} that {n} brings seem like two tendencies at work at the same time when it comes to {topic}.',
      'The spread holds both an opening and a challenge for {topic}: the opening is the {pk} that {p} brings, the challenge is the {nk} that {n} brings.',
    ], [], [
      'The balance you strike between these two sides may largely shape how things unfold.',
      'Which side gains more weight may take shape through the steps you take in this period.',
      'Seeing both sides may help you live this period in a more balanced way.',
      'Leaning on the strong side without underestimating the challenging one seems to be the key to this period.',
    ]],
    temkin: [[
      'When it comes to {topic}, the cards point to a challenging period; the clearest theme is {nk}, and {n} carries it most.',
      'The cards suggest being cautious about {topic} for now; the challenge that stands out is the {nk} that {n} brings.',
      'When it comes to {topic}, the first thing the cards say is that the theme of {nk}, brought by {n}, weighs heavily right now.',
      'The {nk} that {n} brings stands out as the heaviest theme of the reading when it comes to {topic}.',
      'The spread shows a challenging threshold for {topic}; here, the {nk} that {n} brings stands out most.',
    ], [], [
      'The {pk} that {p} brings, on the other hand, shows the side you can hold on to in this period.',
      'In this picture, the side that may give you strength is the {pk} that {p} brings.',
      'Still, the {pk} that {p} brings is something to lean on that may help you carry this weight.',
    ]],
  },
  evet: {
    destek: [[
      'The cards point to a hopeful picture when it comes to {topic}: the {pk} that {p} brings may support this development.',
      'When it comes to {topic}, the cards’ answer shows a positive tendency; the {pk} that {p} brings may make steps in this direction easier.',
      'When it comes to {topic}, the cards look in a positive direction; the {pk} that {p} brings shows this most clearly.',
      'The {pk} that {p} brings is the clearest sign that the door is open when it comes to {topic}.',
      'The tendency of the spread looks favorable for {topic}; the {pk} that {p} brings carries this tendency most.',
    ], [
      'Still, the {nk} that shows up with {n} is a reminder that the outcome depends on the steps you take.',
      '{N}, on the other hand, suggests that the matter of {nk} may need to be talked through first.',
      'The {nk} that {n} brings is the part of the process that asks for attention.',
    ], [
      'Making room for the theme of {pk} may help this development take concrete form.',
      'What shapes the outcome is how you meet the theme of {pk}.',
      'The {pk} that {p} brings is an opening that may grow stronger through the steps you take.',
    ]],
    kosul: [[
      'When it comes to {topic}, the cards’ answer seems to depend on the balance between the {pk} that {p} brings and the {nk} that {n} brings.',
      'When it comes to {topic}, the cards’ answer looks like “maybe, but with some conditions.”',
      'When it comes to {topic}, the cards’ answer seems to depend not on a single direction but on two conditions.',
      'The cards do not answer this question in a single direction; when it comes to {topic}, the outcome seems to depend on conditions.',
      'The spread places an opening and a condition side by side when it comes to {topic}.',
    ], [], [
      'While the {pk} that {p} brings keeps the door open, the {nk} that {n} brings looks like an obstacle to address first.',
      'The {pk} that {p} brings shows an opening in this direction; the {nk} that {n} brings, however, seems to be the matter to work through first.',
      'On one side is the {pk} that {p} brings, on the other the {nk} that {n} brings; which one gains more weight may take shape through the steps you take.',
    ]],
    temkin: [[
      'The cards suggest being cautious about {topic} for now: the {nk} that {n} brings shows that there may be an obstacle in the way.',
      'The {nk} that {n} brings looks like the theme that narrows the path for {topic} right now; the cards’ tendency is weak for now.',
      'The spread shows a weak tendency for {topic} for now; the {nk} that {n} brings weighs on the picture most.',
      'When it comes to {topic}, the cards’ answer points to a weak possibility for now; the obstacle that stands out is the {nk} that {n} brings.',
      'When it comes to {topic}, the cards’ current tendency is weak; the clearest obstacle is the {nk} that {n} brings.',
    ], [], [
      'The {pk} that {p} brings, on the other hand, points to the condition under which the situation may change.',
      'The side that may change the situation is the {pk} that {p} brings.',
      'What may shift the picture is the {pk} that {p} brings.',
    ]],
  },
  karar: {
    destek: [[
      'When it comes to {topic}, the cards lean toward taking a step: the {pk} that {p} brings suggests the ground may be ready.',
      'The cards lean toward taking a step when it comes to {topic}; the clearest sign of this is the {pk} that {p} brings.',
      'The {pk} that {p} brings stands out; the cards lean toward taking a step when it comes to {topic}.',
    ], [
      '{N}, on the other hand, suggests clarifying the matter of {nk} before you decide.',
      'The point not to overlook before deciding is {nk}; {n} shows this.',
      'Before taking a step, it may be worth looking once more at the {nk} that {n} brings.',
    ], []],
    kosul: [[
      'When it comes to {topic}, the cards lean toward waiting for now and first clarifying the {nk} that {n} brings; the {pk} that {p} brings is an opening for the next step.',
      'The cards lean toward waiting for now when it comes to {topic}: even though the {pk} that {p} brings opens the way, the {nk} that {n} brings is the point to resolve first.',
      'Even though the {pk} that {p} brings shows an opening, the cards lean toward waiting until the {nk} that {n} brings becomes clearer when it comes to {topic}.',
    ], [], [
      'Once this point becomes clear, deciding may feel easier.',
      'Finding an answer to this question first may lighten the weight of the decision.',
      'Bringing clarity to this matter may place your choice on firmer ground.',
    ]],
    temkin: [[
      'When it comes to {topic}, the cards lean toward waiting for now: the {nk} that {n} brings suggests that a hasty step may be hard on you.',
      'The cards lean toward waiting for now when it comes to {topic}; the clearest caution is the {nk} that {n} brings.',
      'The {nk} that {n} brings stands out; the cards lean toward waiting for now when it comes to {topic}.',
      'When it comes to {topic}, the cards lean toward waiting for now; the {nk} that {n} brings looks like a caution for the time being.',
      'When it comes to {topic}, the cards lean more toward waiting for now than speeding up; the clearest caution is the {nk} that {n} brings.',
    ], [], [
      'The {pk} that {p} brings, on the other hand, points to how you may build the right ground.',
      'Once the ground is stronger, the side that may give direction is the {pk} that {p} brings.',
      'When you feel ready, the side that may show the way is the {pk} that {p} brings.',
    ]],
  },
  nasil: {
    destek: [[
      'When it comes to {topic}, the key the cards bring forward is {pk}; {p} carries it.',
      'When it comes to {topic}, the cards point most toward the {pk} that {p} brings.',
      'When it comes to {topic}, the cards’ first clue is {pk}; {p} describes this side most.',
      'The {pk} that {p} brings is the clearest path to follow when it comes to {topic}.',
      'The spread brings the theme of {pk} forward for {topic}; {p} describes this path best.',
    ], [
      'The challenging side, on the other hand, is {nk}; {n} suggests paying attention to this tendency.',
      '{N}, on the other hand, is a reminder that a tendency toward {nk} may slow you down.',
      'On this path, it may help to watch for the tendency toward {nk} that {n} brings.',
    ], []],
    kosul: [[
      'When it comes to {topic}, the key the cards bring forward is {pk} ({p}); but the {nk} that {n} brings may make this path harder.',
      'The cards point to two things when it comes to {topic}: the {pk} that {p} brings is the side to strengthen, and the {nk} that {n} brings is the obstacle to notice.',
      'When it comes to {topic}, the path seems to have two parts: the {pk} that {p} brings is your strength, and the {nk} that {n} brings is the side to work on.',
      'The {pk} that {p} brings is your strong side, while the {nk} that {n} brings seems to be what challenges you when it comes to {topic}.',
    ], [], [
      'Keeping both in view seems to be the closest answer to this question.',
      'As you notice the obstacle, using your strong side may become easier.',
      'Naming the obstacle first, then taking a small step with your strong side, may help.',
      'Watching where the obstacle stops you while leaning on your strong side may offer guidance.',
    ]],
    temkin: [[
      'When it comes to {topic}, the cards first point to facing {nk}; {n} shows this.',
      'When it comes to {topic}, the cards point to {nk} as the real knot ({n}).',
      'When it comes to {topic}, the theme at the start of the path is {nk}; {n} shows this.',
      'The {nk} that {n} brings looks like the knot to address first when it comes to {topic}.',
    ], [], [
      'The {pk} that {p} brings, on the other hand, is the strength you can use to untie this knot.',
      'The side you can lean on in this process is the {pk} that {p} brings.',
      'While dealing with this knot, the {pk} that {p} brings may be a support for you.',
    ]],
  },
};

export const NEUTRAL: Record<ModeEn, readonly string[]> = {
  genel: [
    'When it comes to {topic}, the theme that stands out is {pk}; {p} carries it.',
    'The cards draw the most attention to the theme of {pk} when it comes to {topic} ({p}).',
    'When it comes to {topic}, the theme the cards dwell on most is {pk}; {p} carries both the opening and the side to watch.',
  ],
  evet: [
    'The cards point to a possibility around {topic} that is open for now but may grow stronger as conditions ripen; the deciding theme is the {pk} that {p} brings.',
    'When it comes to {topic}, the cards’ tendency is “without rushing for now”; the deciding theme is the {pk} that {p} brings.',
    'When it comes to {topic}, the cards’ tendency depends on conditions; the {pk} that {p} brings shapes the picture most.',
  ],
  karar: [
    'When it comes to {topic}, the cards lean toward waiting for now and first strengthening the ground; the deciding theme is the {pk} that {p} brings.',
    'The cards lean toward waiting for now when it comes to {topic}; for preparation, the deciding theme is the {pk} that {p} brings.',
    'The {pk} that {p} brings is decisive; without rushing, the cards lean toward waiting for now when it comes to {topic}.',
  ],
  nasil: ['When it comes to {topic}, the key the cards bring forward is {pk}; {p} carries it.'],
};

export const SOLO: Record<'kosul' | 'temkin', readonly string[]> = {
  kosul: [
    'Which way this theme develops seems to depend on how you approach it.',
    'This theme carries both an opening and a point to watch.',
    'Using this theme consciously seems to be what really sets the direction of the picture.',
  ],
  temkin: [
    'Noticing this challenge and not rushing may make your next step steadier.',
    'Addressing this point first may help you see the situation more clearly.',
    'Naming this caution may help you choose your next step more consciously.',
    'Looking at this theme without rushing may clarify where you stand.',
  ],
};

export const SOLO_KARAR: readonly string[] = [
  'As your preparation becomes more concrete, the ground for taking a step may grow stronger.',
  'Once this theme becomes clearer, acting may become easier.',
  'Once this theme settles into place, deciding may also become easier.',
];

export const CLOSE: Record<ModeEn, readonly string[]> = {
  genel: [
    'Consciously nurturing the theme of {pk} may strengthen the positive side of the process.',
    'Looking at where the theme of {pk} appears in your life may make the opening of this period more visible.',
    'The {pk} that {p} brings is the clearest support you can lean on in this period.',
  ],
  evet: [
    'Making room for the theme of {pk} may help this development take concrete form.',
    'What shapes the outcome is how you meet the theme of {pk}.',
    'The {pk} that {p} brings is an opening that may grow stronger through the steps you take.',
  ],
  karar: [
    'Clarifying the practical details before taking a step may make this support more concrete.',
    'Testing this support with a small, concrete first step may make your decision easier.',
    'Testing the decision with a small step may show whether this tendency suits you.',
  ],
  nasil: [
    'Nurturing this side with small but steady steps seems to be the closest path to the change you are looking for.',
    'Using this quality consciously in your daily life may be the most concrete answer to your question.',
    'Practicing this side each day through a small action seems to be the most workable answer to your question.',
  ],
};

export const ZAMAN: readonly string[] = [
  'The cards do not show timing; they suggest that how things develop around {topic} seems to depend most on conditions related to {pk} ({p}).',
  'When it comes to {topic}, the cards do not give a timeline, but they show that the theme of {pk} may nurture the process most ({p}).',
];
export const ZAMAN_N: readonly string[] = [
  'The {nk} that {n} brings, on the other hand, shows the factor that may slow the process.',
  'The side that may slow the process is the {nk} that {n} brings.',
];
export const ZIHIN: readonly string[] = [
  'The cards cannot know what the other person is thinking; but when it comes to {topic}, they show that the bond between you is shaped most by the theme of {pk} these days ({p}).',
  'The other person’s inner world cannot be read from the cards; when it comes to {topic}, the cards bring forward the theme of {pk} from your point of view ({p}).',
];
export const ZAMAN_SOLO: Record<ToneEn, readonly string[]> = {
  destek: ['Nurturing this theme may make the process easier.', 'Strengthening this side may open the way for this development.'],
  kosul: ['The flow of the process seems to depend on how you engage with this theme.', 'How you approach this theme may affect the pace of the process.'],
  temkin: ['Being patient with this theme may lighten the weight of the process.', 'Noticing this challenge may be the first step toward turning the process in your favor.'],
};
export const ZIHIN_SOLO: Record<ToneEn, readonly string[]> = {
  destek: ['This suggests there may be ground open to closeness in the relationship.', 'The picture brings to mind a period open to communication.'],
  kosul: ['This theme suggests there may be something between you that has not yet become clear.', 'This brings to mind that the bond between you is going through a somewhat uncertain period.'],
  temkin: ['This theme points to a possible distance or tension between you.', 'This suggests there may be a tension between you that is waiting to be talked about.'],
};
export const ZIHIN_N: Record<ToneEn, readonly string[]> = {
  destek: ['This suggests there may be ground open to closeness in the relationship.', 'The picture brings to mind a period open to communication.'],
  kosul: ['The {nk} that {n} brings, on the other hand, points to something that may not yet have been talked about between you.', '{N}, on the other hand, suggests that the matter of {nk} remains unclear between you.'],
  temkin: ['The {nk} that {n} brings points to a tension that creates distance between you.', '{N}, on the other hand, suggests that the matter of {nk} is creating distance between you.'],
};

/** Karar sorusunun kısa konu öbekleri (Türkçe PLAIN_NP / KARAR_DEGISIM_NP karşılıkları). */
export const PLAIN_NP: Partial<Record<string, string>> = { kariyer: 'your work life', ask: 'your love life', para: 'your finances' };
export const KARAR_DEGISIM_NP: Partial<Record<string, string>> = {
  kariyer: 'In this decision about change at work,', ask: 'In this decision about change in your relationship,', para: 'In this decision about a financial change,',
};
export const ODAK_DEGISIM = 'your wish for change';
export const GENEL_TOPIC = 'the current flow of your life';
export const GENEL_KARAR = 'In this decision,';

/** naturalCardSentence: okura dönük yüklem (Türkçe "akla getiriyor / düşündürüyor"). */
export const NATURAL = ['It brings to mind', 'It suggests'] as const;
export const NATURAL_IT = ['brings to mind', 'suggests'] as const;
/** anchorCardSentence: soruya bağlayan öbek (Türkçe "bu soruda / sorunuz açısından / bu konuda"). */
export const ANCHOR = ['in this question', 'for your question', 'in this matter'] as const;
/** varyPositionOpener: "In the possible development position, " çeşitleri. */
export const OPENER = ['Looking ahead,', 'Looking at where things are heading,', 'In terms of possible development,'] as const;
/** flowText / capHedges: "may" yerine geçen kip (dil bilgisi her öznede aynı kalır). */
export const MAY_ALT = ['might', 'could'] as const;

export const LINK_SAME = ['The {ka} in {A} gives way to the theme of {kb} in {B}.', 'After the theme of {ka} in {A}, {B} brings the theme of {kb} forward.'] as const;
export const LINK_DIFF = ['There is a tension between the theme of {ka} in {A} and the theme of {kb} in {B}.', 'The theme of {ka} in {A} forms a clear contrast with the theme of {kb} in {B}.'] as const;
export const COMBO = [
  'While the {hk} that {H} brings sets up challenging ground, the {uk} that {U} brings shows where you may draw strength on that ground.',
  '{H} brings the theme of {hk} forward; {U}, with {uk}, points to the support still in your hands in this process.',
  '{hk} ({H}) and {uk} ({U}) are in the same picture: what challenges and what heals stand side by side.',
] as const;

/** integrative() şablonları: ortak, zayif, agirlik, gerilim, son, konu (her biri üç çeşit). */
export const INTEG = {
  ortak: [
    'For your question, the real issue is {tema}; {a} and {b} meet at the same point.',
    'What matters most is {tema}; this theme becomes visible through both {a} and {b}.',
    'In this question, the real knot is {tema}; {a} and {b} carry this theme from different angles.',
  ],
  zayif: [
    'For your question, the real issue is {tema}; when the cards are read together, this theme is felt most.',
    'The theme that stands out across the spread is {tema}.',
    'In this question, the common thread of the cards is {tema}; not a single card but the spread as a whole carries this theme.',
  ],
  agirlik: [
    'For your question, the real issue is {tema}; {a} shows this most clearly.',
    'What matters most is {tema}; {a} in particular points this way.',
    'In this question, the real knot is {tema}; the card that carries it most clearly is {a}.',
  ],
  gerilim: [
    '{A} pulls toward {ta}, while {b} pulls toward {tb}; the balance between these two needs seems to be the knot of your question.',
    'On one side is the {ta} that {a} brings, on the other the {tb} that {b} brings; keeping both in view may be the key to this question.',
    'The tug between {ta} and {tb} ({a} and {b}) seems to be the main issue of this reading; making room for both may make things easier for you.',
  ],
  son: [
    'If things continue on their current path, the {sk} that {s} brings may become more visible in the steps ahead.',
    'If this picture does not change, the {sk} side seems likely to gain weight; {s} shows this.',
    '{s} in the last position points to the theme of {sk} possibly gaining weight in the steps ahead.',
  ],
  konu: [
    'When it comes to {konu}, turning this theme into a concrete step seems to be the cards’ clearest call.',
    'When it comes to {konu}, looking at how you live this theme may also make the next step clearer.',
    'Where this theme shows up within {konu} seems to be the real question of the reading.',
  ],
} as const;

/** Kart × konum cümlesi (Türkçe POS_KEY ile aynı anahtarlar, aynı tavsiye işaretleri, üçer çeşit). */
export const POS_KEY: Readonly<Record<string, { readonly tavsiye?: boolean; readonly t: readonly string[] }>> = {
  durum: { t: ['Today’s picture of the situation takes shape around {k}; {kart} shows this.', '{Kart} places the theme of {k} at the center of the current picture.', 'What is happening right now is described best by {k}; the card carrying this is {kart}.'] },
  engel: { t: ['The obstacle in front of you seems to be {k}; {kart} shows this.', '{Kart} suggests that what makes progress harder may be {k}.', 'The theme that narrows the path is {k}; {kart} draws attention to this point.'] },
  oneri: { tavsiye: true, t: ['{Kart} suggests leaning on the theme of {k} in this situation.', 'The theme that may show the way in this situation is {k}; {kart} suggests this.', '{K} seems to be what {kart} suggests putting first.'] },
  dusunce: { t: ['On your mind, {k} seems to come up most; {kart} shows this.', '{Kart} shows that the theme of {k} colors how you look at the matter.', 'At the center of your thoughts is {k}; {kart} reflects this.'] },
  duygu: { t: ['In this matter, {k} seems to take up the most room inside you; {kart} reflects this.', '{Kart} brings the theme of {k} forward on the emotional side.', 'The picture in your heart revolves around {k}; {kart} describes this.'] },
  eylem: { tavsiye: true, t: ['The step you could take relates to the theme of {k}; {kart} shows this direction.', '{Kart} suggests taking the theme of {k} as a guide as you act.', 'The key to a concrete step is {k}; {kart} describes this.'] },
  'gizli-etki': { t: ['The theme quietly at work in the background is {k}; {kart} makes it visible.', '{Kart} suggests that what is working unnoticed may be {k}.', 'The theme that is not seen but affects the situation is {k}; {kart} shows this.'] },
  siz: { t: ['In this matter, what describes you best is {k}; {kart} shows this.', '{Kart} reflects your stance in this matter through the theme of {k}.', 'The theme that stands out on your side is {k}; {kart} carries it.'] },
  'iliski-dinamigi': { t: ['The overall flow of the relationship revolves around {k}; {kart} reflects this.', '{Kart} describes the dynamic between you through the theme of {k}.', 'The rhythm of the bond seems set by {k}; {kart} shows this.'] },
  'ortak-zemin': { tavsiye: true, t: ['The common point that connects you is {k}; {kart} shows this.', '{Kart} brings the theme of {k} forward in your common ground.', 'The theme that nurtures the bond is {k}; {kart} carries it.'] },
  'guclu-yan': { tavsiye: true, t: ['The strength you can lean on is {k}; {kart} shows this.', '{Kart} points to {k} as your strongest support.', 'The theme that gives you strength in this matter is {k}; {kart} carries it.'] },
  zorluk: { t: ['The point to work on is {k}; {kart} shows this.', '{Kart} points to {k} as the place where things feel hard.', 'The theme that challenges you most is {k}; {kart} describes this.'] },
  'yakin-donem': { t: ['In the steps ahead, the theme of {k} may become clearer; {kart} shows this.', '{Kart} suggests that the theme of {k} may come forward in the coming period.', 'The theme that draws attention in the coming period is {k}; {kart} carries it.'] },
  cevre: { t: ['The influence coming from your surroundings carries the theme of {k}; {kart} shows this.', '{Kart} shows that your close circle reflects back to you through the theme of {k}.', 'The conditions around you are described by {k}; {kart} reflects this.'] },
  'umut-kaygi': { t: ['The expectation you carry inside revolves around {k}; {kart} reflects this.', '{Kart} shows that your hopes and worries meet in the theme of {k}.', 'As both hope and worry, {k} stands out; {kart} shows this.'] },
  'yakin-gecmis': { t: ['In the recent influences that prepared today, {k} stands out; {kart} describes this.', 'Behind recent events there seems to be the theme of {k}; {kart} shows this.', '{Kart} shows that the theme of {k} left its mark on the road to today.'] },
};

/**
 * Alan girişleri (içerik çevirisindeki "At work,", "In love," …): okuma başına bir kez. Ayrılık/barışma çeşitleri tek alan sayılır
 * (Türkçe ALAN_CIFT gibi). Uzun söyleyişler önce gelir.
 */
const BREAKUP = 'Around a breakup or reconciliation|Around reconciliation or a breakup|Around a breakup or a reconciliation|In a breakup or reconciliation|In a reconciliation or breakup';
const FAMILY = 'In family relationships or marriage plans|In marriage or family life|In family life or on the road to marriage|In marriage and family matters';
export const AREA_ONCE = new RegExp(`(^|[.!?…]["”’)]?\\s+)(${BREAKUP}|${FAMILY}|At work|In financial matters|In money matters|For personal growth|In family relationships|In family life|In the family|In love|In your studies|In school matters), (\\p{L})`, 'gu');
export const areaKey = (g: string): string => (new RegExp(`^(?:${BREAKUP})$`, 'u').test(g) ? 'breakup' : new RegExp(`^(?:${FAMILY})$`, 'u').test(g) ? 'family' : g === 'In money matters' ? 'In financial matters' : g);
