import type { FaqGroup } from './content.ts';

/**
 * Destek Merkezi SSS'sinin İngilizcesi (avukat cevabı m.13, 22.12.2026: İngilizce destek sayfası tamamlanır). Türkçe FAQ_GROUPS ile
 * aynı gruplar, aynı sorular, aynı sırada ve aynı paragraf sayısıyla (support-page.test.ts denetler). Metinler
 * backend/content/hukuk/en/destek.en.md taslağıyla kelimesi kelimesine aynıdır (aynı test). Bağlantılar Türkçe yollarla yazılır;
 * İngilizce sayfa /gizlilik, /kosullar ve /hesap-silme bağlantılarını ?lang=en ile verir (web/support-page.ts).
 * Yalnız LEGAL_EN_PUBLISHED açıkken /destek?lang=en'de gösterilir. EN: hukuki inceleme bekliyor (not sayfada gösterilmez).
 */
export const FAQ_GROUPS_EN: readonly FaqGroup[] = [
  {
    id: 'hesap', title: 'Account and Profile', icon: 'user',
    items: [
      { id: 'hesap-olusturma', q: 'How do I create an account?', a: [
        'An account is opened in the Poseidon Astro **iOS or Android app**. On the sign-in screen, you enter your email address and then the 6-digit code sent to it; you can also sign in with Apple on iPhone and with Google on Android.',
        'New accounts cannot be opened on the website. You can sign in to the website with the email address of the account you opened in the app.',
      ] },
      { id: 'sifremi-unuttum', q: 'I forgot my password. What should I do?', a: [
        'Poseidon Astro **does not use passwords**, so there is no need to reset one. Each time you sign in, a single-use 6-digit code valid for 10 minutes is sent to your email address. If the code has expired or you cannot find the email, request a new code (also check your junk/spam folder).',
        'If you opened your account with Apple or Google, sign in the same way. For security, if many codes are requested in a short time or a wrong code is entered many times, email sign-in is temporarily blocked; you can try again when that time has passed.',
      ] },
      { id: 'ayni-hesap', q: 'Can I use the same account on the website and in the mobile app?', a: [
        'Yes. The website and the apps use the same account and the same saved people. You sign in to the website with a code sent to your account’s email address. If **Remember me** is not selected on the sign-in screen, your session on the web ends when you close the browser tab; if it is selected, the session stays open for at most 90 days and no new code is requested during that time; at the end of 90 days, you sign in again with a code. Do not check this box on shared computers.',
        'To sign out on all devices, you can use **Profile › Account and data › Sign out everywhere**.',
        'If you used the “Hide My Email” option when signing in with Apple, your account is linked to the relay address created by Apple; you also need to use this address on the website.',
      ] },
      { id: 'ucretsiz-kisi', q: 'How many people can I add with a free account?', a: [
        'With a free account, you can save **5 profiles, including your own**. Profiles you delete no longer count toward the limit; editing a profile’s information does not use a new allowance.',
      ] },
      { id: 'premium-kisi', q: 'How many people can I add with a Premium account?', a: [
        'With Premium, you can save **20 profiles, including your own**; the limit is the same in all three plans.',
        'If Premium ends, no profile is deleted. Profiles above 5 become inactive: you can view, edit, and delete them, but no new analyses can be done with them. You decide which 5 profiles remain active with the “Choose active profiles” step.',
      ] },
      { id: 'kisi-duzenle', q: 'How do I edit my saved people?', a: [
        'In the **Profile** section, open the person and use **Edit birth details**. Editing is free and does not use a new profile allowance.',
        'If the birth date, time, or place of someone close to you changes, consent is requested from that person again; changing only the name does not require consent.',
      ] },
      { id: 'kisi-sil', q: 'How do I delete my saved people?', a: [
        // Son iki cümle avukat cevabı m.4.3'ün uygulamadaki İngilizcesi (mobile/src/legal/related-person.ts) ile aynı.
        'In the Profile section, open the person and select **Delete profile** and then **Yes, delete the profile**. A deleted profile cannot be restored and no longer counts toward your profile limit. When a profile is deleted, the birth details are removed from our active systems. Backups and legally required retention are handled as described in the Privacy Policy.',
      ] },
      { id: 'yakin-onay', q: 'Why is the profile I added for someone close to me “awaiting consent”?', a: [
        'Another person’s birth data are not used in any calculation until that person’s explicit consent has been obtained. You forward the link you get with the **Send consent link** step in the app to the person yourself; the link is valid for 7 days.',
        'If the person refuses, the information is deleted immediately; a profile that is not approved within 14 days is deleted automatically. Details are in Section 4 of the [Privacy Policy](/gizlilik).',
      ] },
    ],
  },
  {
    id: 'premium', title: 'Premium and Subscription', icon: 'crown',
    items: [
      { id: 'premium-avantaj', q: 'What are the benefits of Premium membership?', a: [
        'Premium unlocks the following: the aspect table, advanced menus, house system selection, and detailed reading in the birth chart; other dates and the 30/90-day calendar in transits; the full version of synastry, and composite and Davison charts; Solar Return; the full versions of Progressed Charts, Lunar Return, and Astrocartography; My Emotional World, key influences, the timeline, and other days in daily astrology; all spreads in tarot; all spreads in runes; all of numerology; PDF reports and 20 profiles.',
      ] },
      { id: 'ucretsiz-premium-fark', q: 'What are the differences between free and Premium membership?', a: [
        '**Free:** zodiac signs, the daily sky, today’s personal reading, love and career readings, the basic placements and short reading in the birth chart, the 1-card and 3-card tarot spreads, Rune of the Day and Energy of the Day, 5 profiles.',
        '**Premium:** in addition to the free features, all the content in the previous question, PDF reports, and 20 profiles.',
      ] },
      { id: 'premium-satin-al', q: 'How do I purchase Premium membership?', a: [
        'Premium is purchased from the **Premium** screen in the app; payment is made with your App Store or Google Play account. Plans: Monthly, 6 Months, and Yearly. The current price is shown on the purchase screen. First-time subscribers are offered a 3-day free trial on the Monthly plan and a 7-day free trial on the 6 Months and Yearly plans; eligibility is determined by the store.',
        'Purchases are not made on the website. Details are in Sections 3 and 4 of the [Preliminary Information Form](/on-bilgilendirme).',
      ] },
      { id: 'abonelik-iptal', q: 'How do I cancel my subscription?', a: [
        'The subscription is canceled in the store where you purchased it. **iPhone:** Settings › your Apple Account › Subscriptions. **Android:** Google Play › Profile › Payments & subscriptions › Subscriptions. The **Manage my subscription** button in the app also takes you to this page.',
        'If you do not want the free trial to turn into a paid period, cancel in time: **iPhone:** in your App Store subscription settings at least 24 hours before the trial ends; **Android:** in Google Play subscriptions before the trial ends. The [Premium Subscription Management](#abonelik) section below contains the official store links.',
      ] },
      { id: 'otomatik-yenileme', q: 'Does my subscription renew automatically?', a: [
        'Yes. Unless canceled, the subscription is renewed automatically by the store at the end of each period. When you cancel, Premium continues until the end of the paid period. The terms are in Section 5 of the [Preliminary Information Form](/on-bilgilendirme).',
      ] },
      { id: 'geri-yukle', q: 'How do I restore a membership I purchased?', a: [
        'In the app, use the **Restore purchases** button on the **Premium** or **Subscription management** screen. The App Store or Google Play account you made the purchase with must be signed in on the device. Restoring is possible only in the phone app.',
      ] },
      { id: 'iade', q: 'How do I request a refund?', a: [
        'For purchases you made through the App Store or Google Play, you can submit a standard refund request through the store’s official refund system: [reportaproblem.apple.com](https://reportaproblem.apple.com) for the App Store and the [Google Play refund page](https://support.google.com/googleplay/workflow/9813244) for Google Play.',
        'For withdrawal, statutory termination, refunds for unused subscription time, defective service, and your other consumer rights, you can apply from the [Legal Requests and Support](#yasal-basvuru) section or from the **Subscription Management → Legal Requests and Support** screen in the app. The store does not need to have rejected the refund; Premium is not required, and the request does not end your Premium membership. Terms: Sections 8–9 of the [Terms of Use](/kosullar) and Sections 5–7 of the [Preliminary Information Form](/on-bilgilendirme).',
      ] },
      { id: 'uygulama-silme-abonelik', q: 'If I delete the app, is my subscription canceled?', a: [
        '**No.** Deleting the app, signing out, or deleting your account does not cancel a subscription started through a store. To stop the charges, cancel the subscription in the store where you purchased it.',
      ] },
      { id: 'premium-web', q: 'Can I use my Premium membership on the website?', a: [
        'Yes. Premium is assigned to your account; when you sign in to the website with the same account, the Premium features are also unlocked on the web. Purchasing and restoring, however, are possible only in the phone app.',
      ] },
    ],
  },
  {
    id: 'astroloji', title: 'Astrology and Calculations', icon: 'orbit',
    items: [
      { id: 'dogum-haritasi', q: 'What is a birth chart?', a: [
        'A birth chart is the view of the sky at the moment and place you were born: the positions of the planets in the signs and houses and the aspects between them. In the app, the basic placements and a short reading are free; the aspect table, house system selection, and detailed reading are in Premium.',
      ] },
      { id: 'saat-bilinmiyor', q: 'What should I do if I don’t know my birth time?', a: [
        'In the profile, set the accuracy of the birth time to **unknown**. The calculation is made for local noon, and the Moon’s position is approximate; the rising sign, MC, and houses are not calculated, and a warning is shown on the screen. If you know the time roughly, you can use the **approximate** option.',
      ] },
      { id: 'yukselen', q: 'How is the rising sign calculated?', a: [
        'The rising sign is found from the house calculation by converting the moment of birth to universal time according to its time zone and using the latitude and longitude of the birthplace. Historical daylight saving time rules are taken into account. Because a difference of a few minutes in the birth time can change the rising sign, an accurate time is important.',
      ] },
      { id: 'transit', q: 'What is a transit analysis?', a: [
        'A transit analysis examines the aspects the planets in the sky today, or on a date you choose, make to your birth chart. If you have added the city where you live to your profile, house positions are calculated for that city. Other dates and the 30/90-day calendar are in Premium.',
      ] },
      { id: 'sinastri', q: 'What is a synastry analysis?', a: [
        'Synastry is the comparison of two people’s birth charts and shows the themes of interaction in the relationship. The full version and the composite chart are in Premium; the short result of the Davison chart is free. The profile you saved for the other person must have been activated with that person’s consent.',
      ] },
      { id: 'solar-return', q: 'What is a Solar Return?', a: [
        'A Solar Return is the chart cast for the moment the Sun returns each year to its position at your birth, and it interprets the prominent themes of that year. It is in Premium.',
      ] },
      { id: 'progresyon', q: 'What is a progressed chart?', a: [
        'Progressions (Progressed Charts) examine themes of inner development and maturation by symbolically advancing the birth chart over time. The full version is in Premium.',
      ] },
      { id: 'rektifikasyon', q: 'What is rectification?', a: [
        'Rectification is an astrological method used to correct the birth time based on life events. **Poseidon Astro does not offer a rectification service.**',
      ] },
      { id: 'rektifikasyon-basvuru', q: 'How do I apply for rectification?', a: [
        'Poseidon Astro does not currently accept rectification requests. If you don’t know your birth time, see the question “What should I do if I don’t know my birth time?” above.',
      ] },
      { id: 'gezegen-konum', q: 'How are planetary positions calculated?', a: [
        'Planetary positions are calculated on our server with the **Swiss Ephemeris** library (© Astrodienst AG), which is widely used in astronomical calculations. The time zone of the birthplace and historical daylight saving time rules are taken from the time zone database.',
      ] },
      { id: 'yontemler', q: 'Which methods are used in the astrological calculations?', a: [
        'The tropical zodiac is used. The default house system is **Placidus**; in Premium, Koch, Equal House, Whole Sign, Porphyry, Regiomontanus, and Campanus can also be selected. In polar regions, if Placidus or Koch cannot be calculated, Porphyry is used.',
        'For the lunar node, the true or mean node can be selected, and for rulers, the modern or traditional system (defaults: true node, modern rulers).',
      ] },
      { id: 'pdf', q: 'How do I download PDF astrology reports?', a: [
        'PDF reports are available on the birth chart, Solar Return, Progressed Charts, tarot, and rune screens and are in Premium. On the phone, an A4 PDF is created and the save, share, or print menu opens. On the website, the browser’s print window opens; use the “Save as PDF” option there.',
        'Reports are created on your device and are not stored on the server.',
      ] },
      { id: 'tarot-rune-numeroloji', q: 'How do I use the tarot, rune, and numerology modules?', a: [
        'In tarot, you choose a spread and draw your cards; the 1-card and 3-card spreads are free, and the others are in Premium. In runes, Rune of the Day and Energy of the Day are free, and the other spreads are in Premium. Numerology (including Vedic numerology) is in Premium and is calculated with your profile information.',
        'These readings are for symbolic and personal awareness purposes; they do not contain definitive predictions or guarantees.',
      ] },
    ],
  },
  {
    id: 'teknik', title: 'Technical Support', icon: 'tool',
    items: [
      { id: 'internetsiz', q: 'Does Poseidon Astro work without an internet connection?', a: [
        // Uyarı metni uygulamanın İngilizcesiyle aynı (mobile/src/api/client.ts).
        'No. Because calculations are made on the server, an internet connection is required. If you see the warning “We could not reach the server,” check your connection and try again.',
      ] },
      { id: 'giris-yapamiyorum', q: 'I can’t sign in to the app. What should I do?', a: [
        'Look for the code in your junk/spam folder; the code is valid for 10 minutes, and the most recently requested code must be used. At most 3 codes can be requested within 15 minutes; after many wrong attempts, sign-in is blocked for 1 hour for security (24 hours if it happens again).',
        'Only an account opened in the app can be used to sign in on the website. If the problem continues, create a support request and state the platform you use.',
      ] },
      { id: 'harita-gorunmuyor', q: 'My chart is not displayed. What should I do?', a: [
        'Check your internet connection and make sure you are using the latest version of the app. If a profile you added for someone close to you is “awaiting consent,” or is inactive because Premium has ended, no analysis can be done with that profile.',
        'If the problem continues, state the platform, the app version, and the screen where the problem appears in your support request.',
      ] },
      { id: 'hesaplama-hatasi', q: 'I get an error during a calculation. What should I do?', a: [
        'Check that the birth date, time, and place have been entered correctly; select the birthplace from the list. If the birth time falls on a daylight saving time change (that hour may have occurred twice or not at all), the app points this out separately. If the error continues, create a support request and copy the message on the screen exactly.',
      ] },
      { id: 'dogum-bilgisi-guncelle', q: 'How do I update my birth details?', a: [
        'In the Profile section, open your own profile and use **Edit birth details**. No consent is needed for your own profile; editing is free and does not use a new profile allowance.',
      ] },
      { id: 'talepte-bilgi', q: 'What information should I include in a technical support request?', a: [
        'Write the platform you use (web, iOS, Android), the app version (shown on the Profile › About screen), the device model, the screen on which the problem occurs and what you were doing, and the error message, if any.',
        'Do not share passwords, payment card details, or identity information; do not write your birth details unless they are needed to solve the problem.',
      ] },
      { id: 'talep-takip', q: 'How do I track my support request?', a: [
        // Türkçesi "bu sayfadaki Taleplerim bölümü" der; İngilizce sayfada form yoktur, bölüm destek merkezindedir (/destek#talep).
        'When your request is received, you are given a request number (e.g., PA-2026-000001). If you are signed in, you can see your requests in the **My requests** section of the [support center](/destek#talep). A request you created without signing in can be viewed with the personal tracking link sent to your email; the request number alone does not show the content.',
      ] },
    ],
  },
  {
    id: 'gizlilik', title: 'Privacy and User Rights', icon: 'shield',
    items: [
      { id: 'veri-koruma', q: 'How are my personal data protected?', a: [
        'All connections between the app and the server are encrypted. Only hashes of session keys are stored. There are no advertising or tracking (analytics) tools in the app or on the website.',
        'Which data are processed, for what purpose, and for how long is explained in the [Privacy Policy and KVKK Information Notice](/gizlilik).',
      ] },
      { id: 'veri-kopyasi', q: 'How do I request a copy of my personal data?', a: [
        'After signing in to the app or the website, you can download a copy of your data immediately with **Profile › Account and data › Download my data**.',
        'For other requests, you can write to destek@poseidonastro.com from the email address registered in your account.',
      ] },
      { id: 'hesap-sil', q: 'How do I delete my account?', a: [
        'In the app, use **Profile › Account and data › Delete my account**. If the app is not installed, you can delete your account on the [account deletion page](/hesap-silme) by verifying with an email code.',
        'When the account is deleted, your data are deleted; copies in backups and records that must be kept by law are deleted at the end of the periods in Section 7 of the Privacy Policy.',
      ] },
      { id: 'kvkk-basvuru', q: 'How do I make a request under the KVKK?', a: [
        'You can download a copy of your data and delete your account in the app or on the account deletion page. You can send your other requests to destek@poseidonastro.com from the email address registered in your account, so that your identity can be verified. Requests are resolved free of charge within 30 days at the latest.',
        'Details are in Section 9 of the [Privacy Policy](/gizlilik).',
      ] },
      { id: 'hesap-sil-abonelik', q: 'Does deleting my account also cancel my subscription?', a: [
        '**No.** Deleting the account does not automatically cancel a store subscription, and charges continue in the store. Before deleting your account, cancel your subscription in the store where you purchased it. A subscription cannot be transferred to a new account.',
      ] },
    ],
  },
];
