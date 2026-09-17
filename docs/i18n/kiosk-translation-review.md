# Kiosk translation review — Tagalog and Bisaya (Cebuano)

> **Status: SIGNED OFF 2026-09-18 by the user ("Translations are Correct").** Both languages
> are now `reviewed: true` in `client/kiosk_web/lib/i18n/languages.ts` and the kiosk's language
> picker shows all three. This sheet stays as the record of what was checked — including the
> five specific doubts flagged below, which the sign-off covers. Generated from the shipped
> catalogs in `client/kiosk_web/lib/i18n/messages/`, so it always matches what the code
> contains; regenerate it if the copy changes, and treat a copy change as needing a fresh look
> rather than inheriting this sign-off.

## Who this is for

A native Tagalog speaker and a native Bisaya (Cebuano) speaker. No technical knowledge needed —
read each row, and write a correction in the last column wherever the text sounds wrong,
unnatural, too formal, or could be misunderstood by someone standing at the machine.

## What matters most

- **Section 1 is the priority.** Those messages appear the moment a person is told their bottle
  was refused. A scanner fault must never read as the person's fault, and the instruction must be
  clear enough to follow in a hurry.
- **Keep `{pct}`, `{needs}`, `{level}` and `{mode}` exactly as written** — the kiosk replaces them
  with numbers. Move them within the sentence if the grammar needs it, but do not remove or
  translate them.
- **English loanwords are intentional**: credits, scanner, bin, sensor, conveyor, label, camera,
  charge, phone, PET, landfill, Mode. They match how these words are normally spoken. Replace one
  only if a native word would be clearer to an ordinary user.
- Tone should be **plain and friendly**, not formal. This is a public machine, not a government form.

## Specific points I am unsure of

| Language | Text | Question |
|---|---|---|
| Bisaya | `hawanon` (bin full) | Is this natural for *emptying a bin*? |
| Bisaya | `Tingub` (fact title) | Natural as a one-word slogan for *Together*? |
| Bisaya | `9% Ra` | Word order — would `Ra 9%` or `Ang 9% Ra` read better? |
| Tagalog | `aalisan` (bin full) | Right verb for *will empty it soon*? |
| Both | Fact messages beginning `Ng…` / `Sa…` | In English the title and message form one sentence ("Only 9% / of all plastic…"). Does starting the message with `Ng`/`Sa` read correctly on its own? |

## Tagalog


### 1. Why a bottle was refused — REVIEW THESE FIRST

| Key | English | Tagalog (draft) | Correction |
|---|---|---|---|
| `reject.scannerUnavailable.title` | Scanner unavailable | Hindi available ang scanner | |
| `reject.scannerUnavailable.body` | The bottle scanner isn't responding right now, so nothing was checked. Your bottle is being returned — this isn't a problem with your bottle. Please try again in a moment. | Hindi tumutugon ang bottle scanner ngayon, kaya walang nasuri. Ibinabalik ang iyong bote — ito ay hindi problema ng iyong bote. Pakisubukang muli sa ilang sandali. | |
| `reject.scannerUnavailable.action` | Try Again | Subukang Muli | |
| `reject.lowConfidence.title` | Bottle not confirmed | Hindi nakumpirma ang bote | |
| `reject.lowConfidence.bodyUnknown` | We could see a bottle, but not clearly enough to accept it.  | Nakakita kami ng bote, ngunit hindi malinaw upang tanggapin ito.  | |
| `reject.lowConfidence.bodyPct` | We could see a bottle, but only {pct}% sure (needs {needs}%).  | Nakakita kami ng bote, ngunit {pct}% na tiyak (kailangan {needs}%).  | |
| `reject.lowConfidence.advice` | Make sure it's a plastic PET bottle, turn the label toward the camera, and try again. | Tiyaking ito ay plastik na PET na bote, iharap ang label sa camera, at subukang muli. | |
| `reject.lowConfidence.action` | Try Again | Subukang Muli | |
| `reject.nothingDetected.title` | No bottle detected | Walang nakitang bote | |
| `reject.nothingDetected.body` | The camera couldn't find a bottle. Place one plastic bottle on the conveyor with the label facing the camera, then try again. | Hindi nakakita ng bote ang camera. Maglagay ng isang plastik na bote sa conveyor nang nakaharap ang label sa camera, at subukang muli. | |
| `reject.nothingDetected.action` | Try Again | Subukang Muli | |
| `reject.binNotDetected.title` | Bottle didn't reach the bin | Hindi nakarating sa bin ang bote | |
| `reject.binNotDetected.body` | Your bottle was accepted, but the bin sensor didn't register it, so no credits were awarded. If the bottle is stuck, please ask for assistance. | Tinanggap ang iyong bote, ngunit hindi ito nabasa ng sensor ng bin, kaya walang credits na ibinigay. Kung nakabara ang bote, mangyaring humingi ng tulong. | |
| `reject.binNotDetected.action` | Deposit Another | Magdeposito ng Iba | |
| `reject.binTimeout.title` | Bin didn't confirm in time | Hindi nakumpirma ng bin sa oras | |
| `reject.binTimeout.body` | Your bottle was accepted, but the bin didn't confirm it in time, so no credits were awarded. If the bottle is stuck, please ask for assistance. | Tinanggap ang iyong bote, ngunit hindi ito nakumpirma ng bin sa takdang oras, kaya walang credits na ibinigay. Kung nakabara ang bote, mangyaring humingi ng tulong. | |
| `reject.binTimeout.action` | Deposit Another | Magdeposito ng Iba | |
| `reject.generic.title` | Bottle Rejected | Hindi Tinanggap ang Bote | |
| `reject.generic.body` | Bottle does not meet requirements. Please try again. | Ang bote ay hindi tumutugon sa mga kinakailangan. Pakisubukang muli. | |
| `reject.generic.action` | Try Again | Subukang Muli | |

### 2. Bin almost full / full

| Key | English | Tagalog (draft) | Correction |
|---|---|---|---|
| `bin.almostFullTitle` | The bin is nearly full — {level}% | Malapit nang mapuno ang bin — {level}% | |
| `bin.almostFullBody` | You can still deposit now. It may stop accepting bottles shortly. | Maaari pa kayong magdeposito ngayon. Maaaring huminto ito sa pagtanggap ng bote sa lalong madaling panahon. | |
| `bin.fullTitle` | The bin is full | Puno ang bin | |
| `bin.fullBody` | Thanks for recycling — we just can't take another bottle right now. Our team has been notified and will empty it soon. | Salamat sa pag-recycle — hindi kami makatanggap ng bote sa ngayon. Naabisuhan ang aming team at malapit itong aalisan. | |
| `bin.fullNote` | Please take your bottle back with you and try again later. No credits were deducted, and nothing was charged to your account. | Pakibalik ang iyong bote at subukang muli mamaya. Walang credits na nabawas, at walang singil sa iyong account. | |
| `bin.chargeWithCredits` | Charge with my credits | Mag-charge gamit ang aking credits | |
| `bin.backToMenu` | Back to menu | Bumalik sa menu | |

### 3. Result screen

| Key | English | Tagalog (draft) | Correction |
|---|---|---|---|
| `result.acceptedTitle` | Bottle Accepted! | Tinanggap ang Bote! | |
| `result.acceptedBody` | Credits earned! Mode: {mode} | Nakakuha ng credits! Mode: {mode} | |
| `result.continue` | Continue → | Magpatuloy → | |

### 4. Idle screen prompt

| Key | English | Tagalog (draft) | Correction |
|---|---|---|---|
| `idle.tap` | Tap anywhere to continue | I-tap ang screen para magpatuloy | |
| `lang.label` | Language | Wika | |

### 5. Idle screen facts (rotating)

| Key | English | Tagalog (draft) | Correction |
|---|---|---|---|
| `idle.facts.years450.title` | 450 Years | 450 Taon | |
| `idle.facts.years450.message` | A plastic bottle takes 450 years to fully decompose in nature. | Ang plastik na bote ay nangangailangan ng 450 taon upang ganap na mabulok sa kalikasan. | |
| `idle.facts.tons8m.title` | 8 Million Tons | 8 Milyong Tonelada | |
| `idle.facts.tons8m.message` | Plastic waste enters our oceans every single year worldwide. | Ng plastik na basura ang pumapasok sa ating mga karagatan taun-taon sa buong mundo. | |
| `idle.facts.only9.title` | Only 9% | Tanging 9% | |
| `idle.facts.only9.message` | Of all plastic ever produced has actually been recycled. | Ng lahat ng plastik na ginawa ang tunay na na-recycle. | |
| `idle.facts.freeCharging.title` | Free Charging | Libreng Pag-charge | |
| `idle.facts.freeCharging.message` | Drop a bottle here. Earn credits. Charge your phone — for free. | Magdeposito ng bote dito. Kumita ng credits. I-charge ang iyong phone — nang libre. | |
| `idle.facts.pieces163m.title` | 163 Million | 163 Milyon | |
| `idle.facts.pieces163m.message` | Plastic pieces generated by Filipinos every single day. | Mga piraso ng plastik na nabubuo ng mga Pilipino bawat araw. | |
| `idle.facts.sortRight.title` | Sort It Right | Ihiwalay nang Wasto | |
| `idle.facts.sortRight.message` | Clean your plastic before disposal — dirty plastic goes to landfill. | Linisin ang iyong plastik bago itapon — ang maruming plastik ay dinadala sa landfill. | |
| `idle.facts.energy88.title` | 88% Less Energy | 88% Mas Kaunting Enerhiya | |
| `idle.facts.energy88.message` | Recycling plastic uses 88% less energy than making it from scratch. | Ang pag-recycle ng plastik ay gumagamit ng 88% mas kaunting enerhiya kaysa sa paggawa mula sa simula. | |
| `idle.facts.marineLife.title` | Marine Life | Buhay-Dagat | |
| `idle.facts.marineLife.message` | Over 1 million marine animals die from plastic pollution yearly. | Mahigit 1 milyong hayop-dagat ang namamatay taun-taon dahil sa polusyon ng plastik. | |
| `idle.facts.segregate.title` | Segregate Waste | Paghiwalayin ang Basura | |
| `idle.facts.segregate.message` | Separate plastic, paper, glass, and organic waste at home. | Paghiwalayin ang plastik, papel, salamin, at organikong basura sa bahay. | |
| `idle.facts.chargers4.title` | 4 Chargers | 4 na Charger | |
| `idle.facts.chargers4.message` | EcoCharge supports up to 4 simultaneous phone charging sessions. | Ang EcoCharge ay sumusuporta hanggang 4 na sabay na pag-charge ng phone. | |
| `idle.facts.startSmall.title` | Start Small | Magsimula sa Maliit | |
| `idle.facts.startSmall.message` | One bottle today. One habit formed. A cleaner future ahead. | Isang bote ngayon. Isang nakagawian. Isang mas malinis na hinaharap. | |
| `idle.facts.together.title` | Together | Sama-sama | |
| `idle.facts.together.message` | EcoCharge turns your plastic waste into clean energy for everyone. | Ginagawang malinis na enerhiya ng EcoCharge ang iyong plastik na basura para sa lahat. | |

## Bisaya (Cebuano)


### 1. Why a bottle was refused — REVIEW THESE FIRST

| Key | English | Bisaya (Cebuano) (draft) | Correction |
|---|---|---|---|
| `reject.scannerUnavailable.title` | Scanner unavailable | Dili magamit ang scanner | |
| `reject.scannerUnavailable.body` | The bottle scanner isn't responding right now, so nothing was checked. Your bottle is being returned — this isn't a problem with your bottle. Please try again in a moment. | Ang bottle scanner wala motubag karon, busa walay gisusi. Ang imong botelya gibalik — dili kini problema sa imong botelya. Palihug sulayi pag-usab human sa usa ka kadiyot. | |
| `reject.scannerUnavailable.action` | Try Again | Sulayi Pag-usab | |
| `reject.lowConfidence.title` | Bottle not confirmed | Wala makumpirma ang botelya | |
| `reject.lowConfidence.bodyUnknown` | We could see a bottle, but not clearly enough to accept it.  | Nakakita mi og botelya, apan dili igo nga klaro aron dawaton.  | |
| `reject.lowConfidence.bodyPct` | We could see a bottle, but only {pct}% sure (needs {needs}%).  | Nakakita mi og botelya, apan {pct}% ra nga siguro (kinahanglan {needs}%).  | |
| `reject.lowConfidence.advice` | Make sure it's a plastic PET bottle, turn the label toward the camera, and try again. | Siguroha nga plastik nga PET nga botelya, iatubang ang label sa camera, ug sulayi pag-usab. | |
| `reject.lowConfidence.action` | Try Again | Sulayi Pag-usab | |
| `reject.nothingDetected.title` | No bottle detected | Walay nakit-ang botelya | |
| `reject.nothingDetected.body` | The camera couldn't find a bottle. Place one plastic bottle on the conveyor with the label facing the camera, then try again. | Ang camera wala makakita og botelya. Ibutang ang usa ka plastik nga botelya sa conveyor nga ang label nag-atubang sa camera, dayon sulayi pag-usab. | |
| `reject.nothingDetected.action` | Try Again | Sulayi Pag-usab | |
| `reject.binNotDetected.title` | Bottle didn't reach the bin | Wala miabot sa bin ang botelya | |
| `reject.binNotDetected.body` | Your bottle was accepted, but the bin sensor didn't register it, so no credits were awarded. If the bottle is stuck, please ask for assistance. | Gidawat ang imong botelya, apan wala kini mabasa sa sensor sa bin, busa walay credits nga gihatag. Kung nabara ang botelya, palihug pangayo og tabang. | |
| `reject.binNotDetected.action` | Deposit Another | Pagdeposito og Lain | |
| `reject.binTimeout.title` | Bin didn't confirm in time | Wala makumpirma sa bin sa oras | |
| `reject.binTimeout.body` | Your bottle was accepted, but the bin didn't confirm it in time, so no credits were awarded. If the bottle is stuck, please ask for assistance. | Gidawat ang imong botelya, apan wala kini makumpirma sa bin sa gitakdang oras, busa walay credits nga gihatag. Kung nabara ang botelya, palihug pangayo og tabang. | |
| `reject.binTimeout.action` | Deposit Another | Pagdeposito og Lain | |
| `reject.generic.title` | Bottle Rejected | Gisalikway ang Botelya | |
| `reject.generic.body` | Bottle does not meet requirements. Please try again. | Ang botelya wala makab-ot sa mga kinahanglanon. Palihug sulayi pag-usab. | |
| `reject.generic.action` | Try Again | Sulayi Pag-usab | |

### 2. Bin almost full / full

| Key | English | Bisaya (Cebuano) (draft) | Correction |
|---|---|---|---|
| `bin.almostFullTitle` | The bin is nearly full — {level}% | Hapit na mapuno ang bin — {level}% | |
| `bin.almostFullBody` | You can still deposit now. It may stop accepting bottles shortly. | Mahimo pa nimo pagdeposito karon. Mahimo nga mohunong kini sa pagdawat og botelya sa dili madugay. | |
| `bin.fullTitle` | The bin is full | Puno ang bin | |
| `bin.fullBody` | Thanks for recycling — we just can't take another bottle right now. Our team has been notified and will empty it soon. | Salamat sa pag-recycle — dili mi makadawat og botelya karon. Gipahibalo ang among team ug hapit kini hawanon. | |
| `bin.fullNote` | Please take your bottle back with you and try again later. No credits were deducted, and nothing was charged to your account. | Palihug bawia ang imong botelya ug sulayi pag-usab unya. Walay credits nga gikuhaan, ug walay singil sa imong account. | |
| `bin.chargeWithCredits` | Charge with my credits | Pag-charge gamit ang akong credits | |
| `bin.backToMenu` | Back to menu | Balik sa menu | |

### 3. Result screen

| Key | English | Bisaya (Cebuano) (draft) | Correction |
|---|---|---|---|
| `result.acceptedTitle` | Bottle Accepted! | Gidawat ang Botelya! | |
| `result.acceptedBody` | Credits earned! Mode: {mode} | Nakakuha og credits! Mode: {mode} | |
| `result.continue` | Continue → | Padayon → | |

### 4. Idle screen prompt

| Key | English | Bisaya (Cebuano) (draft) | Correction |
|---|---|---|---|
| `idle.tap` | Tap anywhere to continue | I-tap ang screen aron mopadayon | |
| `lang.label` | Language | Pinulongan | |

### 5. Idle screen facts (rotating)

| Key | English | Bisaya (Cebuano) (draft) | Correction |
|---|---|---|---|
| `idle.facts.years450.title` | 450 Years | 450 ka Tuig | |
| `idle.facts.years450.message` | A plastic bottle takes 450 years to fully decompose in nature. | Ang plastik nga botelya nagkinahanglan og 450 ka tuig aron hingpit nga madunot sa kinaiyahan. | |
| `idle.facts.tons8m.title` | 8 Million Tons | 8 ka Milyon nga Tonelada | |
| `idle.facts.tons8m.message` | Plastic waste enters our oceans every single year worldwide. | Sa plastik nga basura mosulod sa atong kadagatan matag tuig sa tibuok kalibutan. | |
| `idle.facts.only9.title` | Only 9% | 9% Ra | |
| `idle.facts.only9.message` | Of all plastic ever produced has actually been recycled. | Sa tanang plastik nga gihimo ang tinuod nga na-recycle. | |
| `idle.facts.freeCharging.title` | Free Charging | Libre nga Pag-charge | |
| `idle.facts.freeCharging.message` | Drop a bottle here. Earn credits. Charge your phone — for free. | Ibutang ang botelya dinhi. Pagkuha og credits. I-charge ang imong phone — libre. | |
| `idle.facts.pieces163m.title` | 163 Million | 163 ka Milyon | |
| `idle.facts.pieces163m.message` | Plastic pieces generated by Filipinos every single day. | Mga piraso sa plastik nga gihimo sa mga Pilipino matag adlaw. | |
| `idle.facts.sortRight.title` | Sort It Right | Ilain sa Husto | |
| `idle.facts.sortRight.message` | Clean your plastic before disposal — dirty plastic goes to landfill. | Limpyohi ang imong plastik sa dili pa ilabay — ang hugaw nga plastik moadto sa landfill. | |
| `idle.facts.energy88.title` | 88% Less Energy | 88% Gamay nga Enerhiya | |
| `idle.facts.energy88.message` | Recycling plastic uses 88% less energy than making it from scratch. | Ang pag-recycle sa plastik mogamit og 88% nga gamay nga enerhiya kay sa paghimo gikan sa sinugdanan. | |
| `idle.facts.marineLife.title` | Marine Life | Kinabuhi sa Dagat | |
| `idle.facts.marineLife.message` | Over 1 million marine animals die from plastic pollution yearly. | Kapin sa 1 ka milyon nga mga mananap sa dagat mamatay matag tuig tungod sa polusyon sa plastik. | |
| `idle.facts.segregate.title` | Segregate Waste | Ilain ang Basura | |
| `idle.facts.segregate.message` | Separate plastic, paper, glass, and organic waste at home. | Ilain ang plastik, papel, bildo, ug organikong basura sa balay. | |
| `idle.facts.chargers4.title` | 4 Chargers | 4 ka Charger | |
| `idle.facts.chargers4.message` | EcoCharge supports up to 4 simultaneous phone charging sessions. | Ang EcoCharge makasuporta hangtod 4 ka dungan nga pag-charge sa phone. | |
| `idle.facts.startSmall.title` | Start Small | Sugdi sa Gamay | |
| `idle.facts.startSmall.message` | One bottle today. One habit formed. A cleaner future ahead. | Usa ka botelya karon. Usa ka batasan. Usa ka limpyo nga umaabot. | |
| `idle.facts.together.title` | Together | Tingub | |
| `idle.facts.together.message` | EcoCharge turns your plastic waste into clean energy for everyone. | Ang EcoCharge naghimo sa imong plastik nga basura ngadto sa limpyo nga enerhiya alang sa tanan. | |

## After review

1. Apply the corrections to `client/kiosk_web/lib/i18n/messages/tl.ts` / `ceb.ts`.
2. In `client/kiosk_web/lib/i18n/index.tsx`, set `reviewed: true` for the reviewed language.
3. Rebuild and redeploy the kiosk. The language picker appears on the idle screen automatically
   once a second language is reviewed.

To see the drafts on the real screen *before* sign-off, build with `NEXT_PUBLIC_I18N_PREVIEW=1`.
Never deploy that build to the public kiosk.
