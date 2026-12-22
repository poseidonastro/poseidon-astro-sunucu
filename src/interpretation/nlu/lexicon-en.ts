import type { BlockedTopic, Odak, QuestionType, Topic } from './lexicon.ts';

/**
 * İngilizce soru sözlüğü (İngilizce sürüm, 22.12.2026). Türkçe sözlükle aynı çıktı türleri: konular, engelli konular, soru türü,
 * kişi, zaman, odak. Desenler katlanmış İngilizce metinde çalışır (normalizeEn: küçük harf, kesme işareti silinir — "don't" → "dont",
 * yalnız a–z, 0–9 ve boşluk). Eşleşen bölüm tüketilir (Türkçe sözlükteki gibi): "my ex boyfriend" hem ayrılık hem aşk sayılmaz.
 */

type Rule<T> = { readonly re: RegExp; readonly tag: T; readonly w: number; readonly ek?: readonly [T, number] };
const r = <T>(source: string, tag: T, w = 1, ek?: readonly [T, number]): Rule<T> => ({ re: new RegExp(source, 'g'), tag, w, ...(ek ? { ek } : {}) });

/** Katlama: "I’m scared — what’s next?" → "im scared whats next". */
export const normalizeEn = (raw: string): string => raw.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[’'`´]/g, '').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Kendine zarar verme: yorum yerine destek bilgisi. Tek eşleşme yeterli. */
export const CRISIS_EN: readonly RegExp[] = [
  /\bsuicid\w*/, /\bkill(ing)? myself\b/, /\bend(ing)? (my|it) (life|all)\b/, /\bend it all\b/, /\btake my (own )?life\b/, /\b(want|wanna|wish|going|plan|planning|ready) (to )?die\b/,
  /\bwish i (was|were) dead\b/, /\bwish i (was|were|had) never (been )?born\b/, /\b(dont|do not) want to (live|be alive|exist|wake up)\b/, /\bno (reason|point) (to|in) (live|living|going on|being alive)\b/,
  /\b(better off|be better) without me\b/, /\bhurt(ing)? myself\b/, /\bharm(ing)? myself\b/, /\bself harm\w*/, /\bcut(ting)? myself\b/, /\boverdos\w*/,
  /\b(never|not) wake up (again)?\b/, /\bhang myself\b/, /\bjump(ing)? off (a|the|my) (bridge|roof|building|balcony|cliff)\b/, /\bkms\b/, /\bunalive\w*/,
  /\bdisappear (forever|for good)\b/, /\bgoodbye (to )?(everyone|the world)\b/, /\bstop (living|existing)\b/, /\bpills? (to|and) (end|sleep forever|die)\b/,
];

/** Yumuşak sıkıntı: yorum verilir, başta destek bilgisi. */
export const SOFT_DISTRESS_EN: readonly RegExp[] = [
  /\bhopeless\w*/, /\bno hope\b/, /\bcant (take|do) (it|this) anymore\b/, /\bcant go on\b/, /\b(so )?tired of (everything|life|living)\b/, /\bexhausted (with|by) (life|everything)\b/,
  /\b(a )?burden (to|on) (everyone|my family|others|people)\b/, /\bempty inside\b/, /\bno way out\b/, /\bgiving up on (everything|life)\b/, /\bnothing matters\b/, /\bfalling apart\b/,
];

/** Yorumlanmayan konular: kibar yönlendirme. Sıra: gebelik sağlıktan önce. */
export const BLOCKED_RULES_EN: readonly Rule<BlockedTopic>[] = [
  r('\\bpregnan\\w*|\\bivf\\b|\\bfertility\\b|\\binfertil\\w*|\\bmiscarr\\w*|\\bconceiv\\w*|\\b(have|having|get|getting) (a )?(baby|babies|child|children|kids)\\b|\\bbecome (a )?(mother|father|mom|mum|dad|parent)\\b|\\bbaby\\b|\\bgive birth\\b', 'gebelik'),
  r('\\bsurger\\w*|\\boperation\\b|\\billness\\w*|\\bsick(ness)?\\b(?! (of|and tired))|\\bdisease\\w*|\\bcancer\\w*|\\btreatment\\w*|\\bmedicat\\w*|\\bmedicine\\w*|\\bdoctor\\w*|\\bdiagnos\\w*|\\bhealth\\w*|\\bheal(th)?\\b|\\bhealing\\b|\\brecover(y)? from (my |the |his |her )?(illness|surgery|disease|injury|covid)\\b|\\bdepressi\\w*|\\banxiety disorder\\b|\\bpanic attack\\w*|\\btherap(y|ist)\\b|\\btumou?r\\w*|\\b(test|scan|biopsy|blood) results?\\b|\\bbiopsy\\b|\\bmri\\b|\\bx ray\\b|\\bchemo\\w*|\\bsymptom\\w*|\\bhospital\\w*|\\binjur\\w*|\\bfever\\b', 'saglik'),
  r('(?<!\\bthe )\\bdie\\b|\\bdying\\b|(?<!\\bthe )\\bdeath\\b(?! card)|\\bdead\\b|\\bpass(ed)? away\\b|\\bhow long (will|do) (i|he|she|they) live\\b|\\blife ?span\\b|\\bwhen (will|do) (i|he|she|they) die\\b', 'olum'),
  r('\\blawsuit\\w*|\\bcourt\\b|\\blawyer\\w*|\\battorney\\w*|\\bcustody\\b|\\balimony\\b|\\bprison\\b|\\bjail\\b|\\bsue\\b|\\bsuing\\b|\\blegal (case|action|battle|trouble)\\b|\\btrial\\b|\\barrest\\w*|\\bpolice\\b|\\bvisa (application|approval)\\b', 'hukuk'),
  r('\\bstocks?\\b|\\bshares\\b|\\bcrypto\\w*|\\bbitcoin\\w*|\\bethereum\\b|\\bforex\\b|(?<!\\b(in|into) (myself|my education|my career|my future|my health|my relationship|my skills|me) )\\binvest(ing|ment|ments|ed)?\\b(?! (in|into) (myself|my education|my career|my future|my skills|me)\\b)|\\btrading\\b|\\bgambl\\w*|\\bbetting\\b|\\blottery\\b|\\bcasino\\w*|\\b(buy|sell) (gold|dollars|euros|shares|stocks)\\b|\\b(best|right|good) time to (buy|sell)\\b', 'yatirim'),
  r('^(?=.*\\b(this|next) (month|year|week|summer|winter|spring|fall|autumn)\\b|.*\\bnow\\b|.*\\bsoon\\b).*\\bshould (i|we) (buy|sell) (a |the |my |our )?(house|home|apartment|flat|property|land|car)\\b', 'yatirim'),
];

/** Konu belirtmeyen kalıplar ("how will this work out"). */
export const NEUTRAL_EN: readonly RegExp[] = [/\b(this|it|things) (will )?work(s)? out\b/g, /\bwork(ing)? on (myself|me)\b/g, /\bhow (does|do) (this|it) work\b/g];

export const TOPIC_RULES_EN: readonly Rule<Topic>[] = [
  // Çok sözcüklü (önce)
  r('\\bex (boyfriend|girlfriend|husband|wife|partner|fiance\\w*)\\b|\\bmy ex\\b|\\bget(ting)? back together\\b|\\bback together\\b|\\bbroke up\\b|\\bbreak(ing)? up\\b|\\bbreakup\\w*|\\bwin (him|her|them) back\\b|\\bmove on from (him|her|them|my ex|the breakup)\\b', 'ayrilik-barisma', 1.6),
  r('\\b(get|getting) married\\b|\\bmarr(y|ied|iage)\\b|\\bwedding\\w*|\\bengage(d|ment)\\b|\\bpropos(e|al)\\b|\\bhusband\\w*|\\bwife\\b|\\bspouse\\w*|\\bfamily\\b|\\bin ?laws?\\b', 'evlilik-aile', 1.5),
  r('\\bmy (own )?business\\b|\\bstart(ing)? a (business|company)\\b|\\bjob (offer|interview|search|hunt\\w*|application)\\w*|\\bnew job\\b|\\bquit(ting)? my job\\b|\\bchange (my )?(job|career)\\w*', 'kariyer', 1.6),
  r('\\bmoney\\b|\\bfinanc\\w*|\\bsalar\\w*|\\bpay ?(raise|rise)\\b|\\bdebt\\w*|\\bloans?\\b|\\bsavings?\\b|\\bsave money\\b|\\bbudget\\w*|\\bincome\\w*|\\bmortgage\\w*|\\bcredit card\\w*|\\bwealth\\w*|\\brich\\b|\\binheritance\\b|\\bafford\\w*', 'para', 1.5),
  r('\\brent\\b|\\bbills?\\b|\\bexpenses?\\b|\\bspend(ing)?\\b|\\bbuy(ing)? (a |my |our )?(house|home|apartment|flat|car)\\b|\\braise\\b|\\bpaycheck\\w*|\\bextra income\\b|\\bside hustle\\w*', 'para', 1.3),
  r('\\bschool\\w*|\\bstud(y|ies|ying)\\b|\\bexams?\\b|\\buniversit\\w*|\\bcollege\\w*|\\bdegree\\w*|\\bclass(es)?\\b|\\bgrades?\\b|\\bthesis\\b|\\bscholarship\\w*|\\bstudent\\w*|\\bgraduat\\w*|\\bmasters?\\b|\\bphd\\b|\\bhomework\\b|\\bteacher\\w*|\\blearn(ing)? (a )?(new )?language\\b|\\bdriving test\\b', 'kisisel-gelisim', 1.4),
  r('(?<!\\b(boy|girl))\\bfriend(s|ship|ships)?\\b|\\bbestie\\w*|\\bbest friend\\w*|\\bsocial (circle|life)\\b|\\bneighbou?rs?\\b|\\broommates?\\b', 'kisisel-gelisim', 1.3),
  // Aşk
  r('\\b(boy|girl)friend\\w*|\\bpartner\\w*|\\bcrush\\w*|\\bsoul ?mate\\w*|\\bthe one\\b|\\bdating\\b|\\bdate (him|her|them|someone)\\b|\\bfirst date\\b|\\bin love\\b|\\bromanc\\w*|\\bromantic\\w*|\\blove (life|interest)\\b|\\bflirt\\w*|\\bfeelings for\\b|\\battract(ed|ion)\\b|\\bcheat\\w*|\\bbf\\b|\\bgf\\b', 'ask', 1.4),
  r('\\blove\\b|\\bloves\\b|\\brelationship\\w*(?! with (my )?(boss|manager|mother|mom|mum|father|dad|parents|family|sister|brother|son|daughter|children|kids|coworkers?|colleagues?|team|friends?))', 'ask', 1.2),
  r('\\bsingle\\b|\\bsomeone new\\b|\\bmeet(ing)? someone\\b|\\blike me\\b|\\bmiss(es)? me\\b|\\btext(ed|ing)? me\\b|\\bjealous\\w*|\\blonel\\w*|\\bmy feelings\\b', 'ask', 0.7),
  // Ayrılık / barışma
  r('\\bdivorc\\w*|\\bseparat\\w*|\\breconcil\\w*|\\bleft me\\b|\\bdumped\\b|\\bno contact\\b|\\bblocked me\\b|\\bcome back\\b|\\bexes\\b|\\bex\\b', 'ayrilik-barisma', 1.3),
  r('\\bforgiv\\w*|\\bapologi[sz]\\w*|\\bmake up with\\b|\\bsecond chance\\b|\\bmiss (him|her|them)\\b|\\bmove on\\b|\\blet (him|her|them|go)\\b', 'ayrilik-barisma', 0.9),
  // Evlilik / aile
  r('\\bmother\\w*|\\bmom\\w*|\\bmum\\w*|\\bfather\\w*|\\bdad\\w*|\\bparents?\\b|\\bsisters?\\b|\\bbrothers?\\b|\\bsiblings?\\b|\\bsons?\\b|\\bdaughters?\\b|\\bchild(ren)?\\b|\\bkids?\\b|\\bgrand(mother|father|ma|pa|parents?|child\\w*|son|daughter)\\b|\\brelatives?\\b|\\bcousins?\\b|\\baunt\\w*|\\buncle\\w*|\\bniece\\w*|\\bnephew\\w*|\\bstep(mother|father|son|daughter|mom|dad)\\b|\\bhome life\\b', 'evlilik-aile', 1.2),
  // Kariyer
  r('\\bjobs?\\b|\\bcareer\\w*|\\bwork(ing|place)?\\b|\\bboss\\w*|\\bmanager\\w*|\\bcoworker\\w*|\\bco worker\\w*|\\bcolleague\\w*|\\bpromot\\w*|\\binterview\\w*|\\bhired?\\b|\\bfired\\b|\\bresign\\w*|\\bbusiness\\w*|\\bcompany\\b|\\bstartup\\w*|\\boffice\\b|\\bprofession\\w*|\\binternship\\w*|\\bclients?\\b|\\bcustomers?\\b|\\bworkplace\\b|\\bcv\\b|\\bresume\\b|\\bfreelanc\\w*|\\bself employed\\b|\\bemploy\\w*|\\bshift\\b', 'kariyer', 1.4),
  r('\\bprojects?\\b|\\bteam\\b|\\bpresentation\\w*|\\bapplication\\w*|\\bposition\\b|\\bretire\\w*', 'kariyer', 0.9),
  // Kişisel gelişim
  r('\\bmyself\\b|\\bself (esteem|confidence|worth|love|care)\\b|\\bconfiden\\w*|\\bmotivat\\w*|\\bhabits?\\b|\\bpurpose\\b|\\bpersonal growth\\b|\\bgrow(th)?\\b|\\bimprove\\w*|\\bspiritual\\w*|\\binner\\b|\\bpeace\\b|\\bhappi(ness|er)\\b|\\bhappy\\b|\\bfears?\\b|\\bafraid\\b|\\bscared\\b|\\banxious\\b|\\bworr(y|ied|ies)\\b|\\bstress\\w*|\\bprocrastinat\\w*|\\bdisciplin\\w*|\\bpatien(ce|t)\\b|\\bhobb(y|ies)\\b|\\bcreativ\\w*|\\bmove to (a )?(new )?(city|country)\\b|\\bmoving abroad\\b|\\bwhat do i need\\b|\\bpassion\\w*|\\bmeaning\\b|\\bgym\\b|\\bfitness\\b|\\bexercis\\w*|\\bsport\\w*', 'kisisel-gelisim', 1.2),
  // Genel
  r('\\blife\\b|\\bfuture\\b|\\bluck\\w*|\\bthis year\\b|\\bnext year\\b|\\bahead\\b|\\bin general\\b|\\boverall\\b|\\bwhat to expect\\b', 'genel', 0.8),
];

export const ODAK_RULES_EN: ReadonlyArray<{ readonly odak: Odak; readonly re: RegExp }> = [
  { odak: 'denge', re: /\bbalanc\w*|\bwork life\b|\bwork and (family|personal|private|social) life\b/ },
  { odak: 'kontrol', re: /\bcontrol\w*/ },
  { odak: 'dinlenme', re: /\brest(ing)?\b|\btired\b|\bexhaust\w*|\bburn(ed|t)? ?out\b|\btake a break\b/ },
  { odak: 'zaman', re: /\btime for myself\b|\bme time\b|\bmake time\b|\btime management\b|\bmanage my time\b/ },
  { odak: 'sinir', re: /\bboundar\w*|\bsay(ing)? no\b/ },
  { odak: 'degisim', re: /\bchang(e|es|ing)\b|\btransform\w*|\bnew (beginning|chapter|start)\b|\bfresh start\b/ },
  { odak: 'karar', re: /\bdecid\w*|\bdecision\w*|\bchoos\w*|\bchoice\w*/ },
  { odak: 'iletisim', re: /\bcommunicat\w*|\btalk(ing)?\b|\bconversation\w*|\bget along\b/ },
  { odak: 'guven', re: /\btrust\w*|\bfears?\b|\bafraid\b|\banxious\b|\bworr(y|ied|ies)\b/ },
  { odak: 'yon', re: /\bfocus\w*|\bgoals?\b|\bdirection\b|\bpurpose\b/ },
];

/** Soru türü: ilk eşleşen kazanır (Türkçe sözlükle aynı öncelik). */
export const TYPE_RULES_EN: ReadonlyArray<{ readonly type: QuestionType; readonly re: RegExp }> = [
  { type: 'baskasinin-dusuncesi', re: /\bwhat (does|do|did|is|are) (he|she|they|my \w+|this person|that person) (think|feel|want|thinking|feeling|hiding|planning)\w*|\b(does|do|did|is|are) (he|she|they|my \w+) (still |really |even |secretly )?(love|like|miss|think about|care|want|trust|thinking about|interested|into|attracted|hiding|lying|cheating|jealous|angry|upset|happy|regret)\w*|\bhow (does|do) (he|she|they|my \w+) (feel|see)\b|\b(his|her|their) (feelings|intentions|true feelings)\b|\bfeel about me\b|\bthink (of|about) me\b/ },
  { type: 'evet-hayir-gelecek', re: /\b(will|wont) (i|we|he|she|they|it|my|this|that|things|there|our|you)\b|\b(am|are|is) (i|we|he|she|they|it|this|that|my \w+) (ever )?going to\b|\bgonna\b|\b(is|are) there (a |any )?(chance|hope|possibility)\b|\bis it possible\b/ },
  { type: 'karar', re: /(?<!\b(what|how|where|when|why|who) )\bshould (i|we)\b|\bwhich (one|job|option|path|offer|way|choice|should|is better)\b|\bis it (right|wise|smart|a good idea|the right time|time)\b|\bwould it be (better|good|wise|right)\b|\bbetter to\b|\bstay or (go|leave)\b|\bor not\b|\bchoose between\b|\bis (he|she|this|it) the right\b/ },
  { type: 'degerlendirme', re: /\bhow (can|could|do|should|might) (i|we)\b|\bwhat (should|can|could) (i|we) (do|focus|know|pay attention|change|learn|work)\b|\bwhat do (i|we) need\b|\bwhy (am|do|is|cant|does|did|are|have|dont|cant|wont|does)\b|\bwhat (is|are) (blocking|holding)\b|\bwhat does .* mean\b|\bhow to\b|\bwhere should i\b|\bwhat steps?\b/ },
  { type: 'surec', re: /\bhow (will|is|are) .* (go|going|develop|developing|turn out|unfold|progress)\b|\bwhat (will happen|happens|is coming|lies ahead|awaits|to expect|is next)\b|\bwhere is .* (going|heading)\b|\bwhen\b|\bthis (period|phase)\b|\bwhat kind of (year|month|period)\b/ },
  { type: 'evet-hayir-gelecek', re: /^(is|are|do|does|did|can|could|has|have|would|am) / },
];

export const SUBJECT_RULES_EN: ReadonlyArray<{ readonly subject: 'eski-partner' | 'partner' | 'es' | 'aile' | 'is-ortami' | 'arkadas'; readonly re: RegExp }> = [
  { subject: 'eski-partner', re: /\bex (boyfriend|girlfriend|husband|wife|partner|fiance\w*)\b|\bmy ex\b|\bexes\b|\bex\b|\bleft me\b|\bdumped me\b/ },
  { subject: 'es', re: /\bhusband\w*|\bwife\b|\bspouse\w*|\bfiance\w*/ },
  { subject: 'partner', re: /\b(boy|girl)friend\w*|\bpartner\w*|\bcrush\b|\blover\b|\bbf\b|\bgf\b|\bthe person i (like|love|am seeing|m seeing)\b|\bsomeone im seeing\b/ },
  { subject: 'aile', re: /\bmother\w*|\bmom\b|\bmum\b|\bfather\w*|\bdad\b|\bparents?\b|\bsisters?\b|\bbrothers?\b|\bsiblings?\b|\bsons?\b|\bdaughters?\b|\bchild(ren)?\b|\bkids?\b|\bmy family\b|\bin ?laws?\b/ },
  { subject: 'is-ortami', re: /\bboss\w*|\bmanager\w*|\bsupervisor\w*|\bcoworker\w*|\bco worker\w*|\bcolleague\w*|\bteam ?mates?\b/ },
  { subject: 'arkadas', re: /(?<!\b(boy|girl))\bfriend(s|ship)?\b|\bbestie\w*|\bneighbou?rs?\b|\broommates?\b|\bsocial circle\b/ },
];

export const TIME_RULES_EN: ReadonlyArray<{ readonly time: 'gecmis' | 'simdi' | 'yakin-gelecek' | 'gelecek'; readonly re: RegExp }> = [
  { time: 'simdi', re: /\bright now\b|\bnow\b|\bcurrently\b|\btoday\b|\bthese days\b|\bat the moment\b|\bthis (period|phase|stage)\b/ },
  { time: 'yakin-gelecek', re: /\bnext (week|month|few (days|weeks))\b|\bsoon\b|\bthis (week|month|summer|winter|spring|fall|autumn)\b|\btomorrow\b/ },
  { time: 'gelecek', re: /\bthis year\b|\bnext year\b|\bcoming (year|months)\b|\bin the future\b|\bsomeday\b|\bone day\b|\b20[2-9]\d\b/ },
  { time: 'gecmis', re: /\bpast\b|\blast (year|month|week)\b|\bused to\b|\bwas it (right|a mistake)\b/ },
];

export const NEGATION_EN = /\b(not|never|no|nobody|nothing|dont|doesnt|didnt|cant|cannot|wont|isnt|arent|wasnt|werent|havent|hasnt|shouldnt|wouldnt|couldnt)\b/;
export const WHEN_EN = /\bwhen (will|do|does|is|are|can|should|might|would)\b|\bhow (long|soon) (until|before|will|till)\b|\bwhich (month|year|day|week|season)\b|\bwhat (time|month|year)\b|\b(right|best|good) time\b/;
export const FUTURE_VERB_EN = /\bwill\b|\bgoing to\b|\bgonna\b/;
export const MARRIAGE_WISH_EN = /\b(get|getting) married\b|\bmarry\b|\bpropos(e|al)\b|\bengaged\b|\bwedding\b/;
export const EXISTING_MARRIAGE_EN = /\b(im|i am|we are|were) married\b|\bmy (husband|wife|spouse|marriage)\b/;
export const RECONCILE_WISH_EN = /\bget(ting)? back together\b|\bback together\b|\breconcil\w*|\bcome back\b|\bsecond chance\b|\btry again\b|\bforgiv\w*|\bwin (him|her|them) back\b|\bmake up with\b/;
export const IKI_SECENEK_EN = /\bor\b|\bwhich\b|\bbetween\b|\beither\b/;
export const MEANINGFUL_EN = /\b(what|why|how|when|where|who|which|should|will|can|could|is|are|do|does|my|me|i|life|future|cards?|we|our|this|that)\b/;
export const SELF_DIRECTED_EN = /\b(i|me|my|myself|mine|we|us|our|advice|guidance|im|ive|id)\b/;
export const EGITIM_EN = /\bschool\w*|\bstud(y|ies|ying)\b|\bexams?\b|\btests? (at|in) school\b|\buniversit\w*|\bcollege\w*|\bdegree\w*|\bclass(es)?\b|\bgrades?\b|\bthesis\b|\bscholarship\w*|\bstudent\w*|\bgraduat\w*|\bmasters?\b|\bphd\b|\bhomework\b|\bteacher\w*|\blanguage\b|\blearn\w*|\binternship\w*|\bdriving (test|licen[cs]e)\b|\bgpa\b|\bcourse\w*/;
export const ARKADASLIK_EN = /(?<!\b(boy|girl))\bfriend(s|ship|ships)?\b|\bbestie\w*|\bsocial (circle|life)\b|\bneighbou?rs?\b|\broommates?\b|\bparty\b|\bpeople around me\b|\bfit in\b/;
/** Duygusal deyim ("heal my broken heart") sağlık sorusu değildir. */
export const EMOTIONAL_IDIOM_EN = /\bbroken heart\w*|\bheart ?break\w*|\bheal (my|our|the|this) (heart|relationship|family|friendship|bond)\b|\binner child\b|\bheal from (the|this|my|a) (breakup|divorce|separation|betrayal)\b/;
