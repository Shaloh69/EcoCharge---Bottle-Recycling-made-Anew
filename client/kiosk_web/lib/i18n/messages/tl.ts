import type { Messages } from "./en";

/**
 * Tagalog — reviewed and approved by the user 2026-09-18.
 *
 * Live on the kiosk. The review gate in ../languages.ts is what held these
 * back until a person confirmed them; the sheet used for that review is
 * docs/i18n/kiosk-translation-review.md. Edit the copy there and here
 * together, so the sheet keeps matching what ships.
 */
const tl: Messages = {
  lang: {
    label: "Wika",
  },

  idle: {
    tap: "I-tap ang screen para magpatuloy",
    facts: {
      years450: {
        title: "450 Taon",
        message:
          "Ang plastik na bote ay nangangailangan ng 450 taon upang ganap na mabulok sa kalikasan.",
      },
      tons8m: {
        title: "8 Milyong Tonelada",
        message:
          "Ng plastik na basura ang pumapasok sa ating mga karagatan taun-taon sa buong mundo.",
      },
      only9: {
        title: "Tanging 9%",
        message: "Ng lahat ng plastik na ginawa ang tunay na na-recycle.",
      },
      freeCharging: {
        title: "Libreng Pag-charge",
        message:
          "Magdeposito ng bote dito. Kumita ng credits. I-charge ang iyong phone — nang libre.",
      },
      pieces163m: {
        title: "163 Milyon",
        message: "Mga piraso ng plastik na nabubuo ng mga Pilipino bawat araw.",
      },
      sortRight: {
        title: "Ihiwalay nang Wasto",
        message:
          "Linisin ang iyong plastik bago itapon — ang maruming plastik ay dinadala sa landfill.",
      },
      energy88: {
        title: "88% Mas Kaunting Enerhiya",
        message:
          "Ang pag-recycle ng plastik ay gumagamit ng 88% mas kaunting enerhiya kaysa sa paggawa mula sa simula.",
      },
      marineLife: {
        title: "Buhay-Dagat",
        message:
          "Mahigit 1 milyong hayop-dagat ang namamatay taun-taon dahil sa polusyon ng plastik.",
      },
      segregate: {
        title: "Paghiwalayin ang Basura",
        message:
          "Paghiwalayin ang plastik, papel, salamin, at organikong basura sa bahay.",
      },
      chargers4: {
        title: "4 na Charger",
        message:
          "Ang EcoCharge ay sumusuporta hanggang 4 na sabay na pag-charge ng phone.",
      },
      startSmall: {
        title: "Magsimula sa Maliit",
        message:
          "Isang bote ngayon. Isang nakagawian. Isang mas malinis na hinaharap.",
      },
      together: {
        title: "Sama-sama",
        message:
          "Ginagawang malinis na enerhiya ng EcoCharge ang iyong plastik na basura para sa lahat.",
      },
    },
  },

  reject: {
    scannerUnavailable: {
      title: "Hindi available ang scanner",
      body:
        "Hindi tumutugon ang bottle scanner ngayon, kaya walang nasuri. " +
        "Ibinabalik ang iyong bote — ito ay hindi problema ng iyong bote. " +
        "Pakisubukang muli sa ilang sandali.",
      action: "Subukang Muli",
    },
    lowConfidence: {
      title: "Hindi nakumpirma ang bote",
      bodyUnknown:
        "Nakakita kami ng bote, ngunit hindi malinaw upang tanggapin ito. ",
      bodyPct:
        "Nakakita kami ng bote, ngunit {pct}% na tiyak (kailangan {needs}%). ",
      advice:
        "Tiyaking ito ay plastik na PET na bote, iharap ang label sa camera, at subukang muli.",
      action: "Subukang Muli",
    },
    nothingDetected: {
      title: "Walang nakitang bote",
      body:
        "Hindi nakakita ng bote ang camera. Maglagay ng isang plastik na bote sa conveyor " +
        "nang nakaharap ang label sa camera, at subukang muli.",
      action: "Subukang Muli",
    },
    binNotDetected: {
      title: "Hindi nakarating sa bin ang bote",
      body:
        "Tinanggap ang iyong bote, ngunit hindi ito nabasa ng sensor ng bin, kaya walang " +
        "credits na ibinigay. Kung nakabara ang bote, mangyaring humingi ng tulong.",
      action: "Magdeposito ng Iba",
    },
    binTimeout: {
      title: "Hindi nakumpirma ng bin sa oras",
      body:
        "Tinanggap ang iyong bote, ngunit hindi ito nakumpirma ng bin sa takdang oras, kaya " +
        "walang credits na ibinigay. Kung nakabara ang bote, mangyaring humingi ng tulong.",
      action: "Magdeposito ng Iba",
    },
    generic: {
      title: "Hindi Tinanggap ang Bote",
      body: "Ang bote ay hindi tumutugon sa mga kinakailangan. Pakisubukang muli.",
      action: "Subukang Muli",
    },
  },

  result: {
    acceptedTitle: "Tinanggap ang Bote!",
    acceptedBody: "Nakakuha ng credits! Mode: {mode}",
    continue: "Magpatuloy →",
  },

  bin: {
    almostFullTitle: "Malapit nang mapuno ang bin — {level}%",
    almostFullBody:
      "Maaari pa kayong magdeposito ngayon. Maaaring huminto ito sa pagtanggap ng bote sa lalong madaling panahon.",
    fullTitle: "Puno ang bin",
    fullBody:
      "Salamat sa pag-recycle — hindi kami makatanggap ng bote sa ngayon. " +
      "Naabisuhan ang aming team at malapit itong aalisan.",
    fullNote:
      "Pakibalik ang iyong bote at subukang muli mamaya. Walang credits na " +
      "nabawas, at walang singil sa iyong account.",
    chargeWithCredits: "Mag-charge gamit ang aking credits",
    backToMenu: "Bumalik sa menu",
  },

  dataset: {
    title: "Babalik kami sandali",
    sentence:
      "Tinuturuan namin ang scanner na makilala ang mas maraming bote, kaya naka-pause muna ang kiosk. Ligtas ang iyong mga credits.",
  },
};

export default tl;
