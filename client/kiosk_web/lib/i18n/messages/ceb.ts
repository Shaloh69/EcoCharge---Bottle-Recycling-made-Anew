import type { Messages } from "./en";

/**
 * Bisaya (Cebuano) — reviewed and approved by the user 2026-09-18.
 *
 * Live on the kiosk. The review gate in ../languages.ts is what held these
 * back until a person confirmed them; the sheet used for that review is
 * docs/i18n/kiosk-translation-review.md. Edit the copy there and here
 * together, so the sheet keeps matching what ships.
 */
const ceb: Messages = {
  lang: {
    label: "Pinulongan",
  },

  idle: {
    tap: "I-tap ang screen aron mopadayon",
    facts: {
      years450: {
        title: "450 ka Tuig",
        message:
          "Ang plastik nga botelya nagkinahanglan og 450 ka tuig aron hingpit nga madunot sa kinaiyahan.",
      },
      tons8m: {
        title: "8 ka Milyon nga Tonelada",
        message:
          "Sa plastik nga basura mosulod sa atong kadagatan matag tuig sa tibuok kalibutan.",
      },
      only9: {
        title: "9% Ra",
        message: "Sa tanang plastik nga gihimo ang tinuod nga na-recycle.",
      },
      freeCharging: {
        title: "Libre nga Pag-charge",
        message:
          "Ibutang ang botelya dinhi. Pagkuha og credits. I-charge ang imong phone — libre.",
      },
      pieces163m: {
        title: "163 ka Milyon",
        message:
          "Mga piraso sa plastik nga gihimo sa mga Pilipino matag adlaw.",
      },
      sortRight: {
        title: "Ilain sa Husto",
        message:
          "Limpyohi ang imong plastik sa dili pa ilabay — ang hugaw nga plastik moadto sa landfill.",
      },
      energy88: {
        title: "88% Gamay nga Enerhiya",
        message:
          "Ang pag-recycle sa plastik mogamit og 88% nga gamay nga enerhiya kay sa paghimo gikan sa sinugdanan.",
      },
      marineLife: {
        title: "Kinabuhi sa Dagat",
        message:
          "Kapin sa 1 ka milyon nga mga mananap sa dagat mamatay matag tuig tungod sa polusyon sa plastik.",
      },
      segregate: {
        title: "Ilain ang Basura",
        message:
          "Ilain ang plastik, papel, bildo, ug organikong basura sa balay.",
      },
      chargers4: {
        title: "4 ka Charger",
        message:
          "Ang EcoCharge makasuporta hangtod 4 ka dungan nga pag-charge sa phone.",
      },
      startSmall: {
        title: "Sugdi sa Gamay",
        message:
          "Usa ka botelya karon. Usa ka batasan. Usa ka limpyo nga umaabot.",
      },
      together: {
        title: "Tingub",
        message:
          "Ang EcoCharge naghimo sa imong plastik nga basura ngadto sa limpyo nga enerhiya alang sa tanan.",
      },
    },
  },

  reject: {
    scannerUnavailable: {
      title: "Dili magamit ang scanner",
      body:
        "Ang bottle scanner wala motubag karon, busa walay gisusi. " +
        "Ang imong botelya gibalik — dili kini problema sa imong botelya. " +
        "Palihug sulayi pag-usab human sa usa ka kadiyot.",
      action: "Sulayi Pag-usab",
    },
    lowConfidence: {
      title: "Wala makumpirma ang botelya",
      bodyUnknown:
        "Nakakita mi og botelya, apan dili igo nga klaro aron dawaton. ",
      bodyPct:
        "Nakakita mi og botelya, apan {pct}% ra nga siguro (kinahanglan {needs}%). ",
      advice:
        "Siguroha nga plastik nga PET nga botelya, iatubang ang label sa camera, ug sulayi pag-usab.",
      action: "Sulayi Pag-usab",
    },
    nothingDetected: {
      title: "Walay nakit-ang botelya",
      body:
        "Ang camera wala makakita og botelya. Ibutang ang usa ka plastik nga botelya sa " +
        "conveyor nga ang label nag-atubang sa camera, dayon sulayi pag-usab.",
      action: "Sulayi Pag-usab",
    },
    binNotDetected: {
      title: "Wala miabot sa bin ang botelya",
      body:
        "Gidawat ang imong botelya, apan wala kini mabasa sa sensor sa bin, busa walay " +
        "credits nga gihatag. Kung nabara ang botelya, palihug pangayo og tabang.",
      action: "Pagdeposito og Lain",
    },
    binTimeout: {
      title: "Wala makumpirma sa bin sa oras",
      body:
        "Gidawat ang imong botelya, apan wala kini makumpirma sa bin sa gitakdang oras, " +
        "busa walay credits nga gihatag. Kung nabara ang botelya, palihug pangayo og tabang.",
      action: "Pagdeposito og Lain",
    },
    generic: {
      title: "Gisalikway ang Botelya",
      body: "Ang botelya wala makab-ot sa mga kinahanglanon. Palihug sulayi pag-usab.",
      action: "Sulayi Pag-usab",
    },
  },

  result: {
    acceptedTitle: "Gidawat ang Botelya!",
    acceptedBody: "Nakakuha og credits! Mode: {mode}",
    continue: "Padayon →",
  },

  bin: {
    almostFullTitle: "Hapit na mapuno ang bin — {level}%",
    almostFullBody:
      "Mahimo pa nimo pagdeposito karon. Mahimo nga mohunong kini sa pagdawat og botelya sa dili madugay.",
    fullTitle: "Puno ang bin",
    fullBody:
      "Salamat sa pag-recycle — dili mi makadawat og botelya karon. " +
      "Gipahibalo ang among team ug hapit kini hawanon.",
    fullNote:
      "Palihug bawia ang imong botelya ug sulayi pag-usab unya. Walay credits nga " +
      "gikuhaan, ug walay singil sa imong account.",
    chargeWithCredits: "Pag-charge gamit ang akong credits",
    backToMenu: "Balik sa menu",
  },

  dataset: {
    title: "Balik mi karon dayon",
    sentence:
      "Gitudloan namo ang scanner nga makaila og mas daghang botelya, mao nga naka-pause una ang kiosk. Luwas ang imong mga credits.",
  },
};

export default ceb;
