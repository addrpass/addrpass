import type { Landing } from "./en";

const nl: Landing = {
  meta: {
    title: "AddrPass. Deel een token, geen adres.",
    description:
      "Deel een token, geen adres. Eén token vervangt uw adres bij de winkel, bij de vervoerder en op het etiket. De bezorger scant het aan de deur. Daarna verloopt het.",
    og: "nl_NL",
  },
  nav: {
    main: "Hoofdmenu",
    how: "Zo werkt het",
    people: "Particulieren",
    retailers: "Winkels",
    carriers: "Vervoerders",
    pricing: "Prijzen",
    docs: "Docs",
    signIn: "Inloggen",
    dashboard: "Dashboard",
    create: "Maak een pas",
    start: "Maak een pas",
    open: "Menu openen",
    close: "Menu sluiten",
    language: "Taal",
  },
  hero: {
    kicker: "Voor particulieren, winkels en vervoerders",
    title: ["Deel een token.", "Geen adres."],
    lead: "Eén token vervangt uw adres bij de winkel, bij de vervoerder en op het etiket. De bezorger scant het aan de deur. Daarna verloopt het.",
    watch: "Bekijk de film",
    free: "Gratis. 3 adressen. Geen creditcard nodig.",
  },
  preview: {
    aria: "Voorbeeld van het product",
    stored: "Opgeslagen · Thuis",
    country: "Nederland",
    encrypted: "Versleuteld opgeslagen",
    pass: "Pas",
    active: "Actief",
    facts: [
      ["Bereik", "Bezorging"],
      ["Verloopt", "Na bezorging"],
      ["Gelezen", "2 van 5"],
    ],
    log: ["12 dec 10:42 · Bezorger 0417 · scan", "11 dec 16:02 · Winkel · token"],
    qr: "QR-code van de pas",
  },
  film: {
    title: "De werking in één minuut.",
    film: "Film",
    narrated: "Met voice-over",
    captioned: "Met ondertiteling",
    aria: "AddrPass-film en video's per stap",
  },
  steps: {
    title: "Vijf stappen.",
    play: "Start",
    step: "stap",
    items: [
      { name: "Delen", line: "De eigenaar bewaart één adres en maakt een pas." },
      { name: "Winkel", line: "De winkel bewaart een token bij de bestelling." },
      { name: "Etiket", line: "De vervoerder leest een zone. Op het etiket staat een code." },
      { name: "Bezorging", line: "De bezorger scant. Het adres verschijnt één keer." },
      { name: "Verloop", line: "Na de bezorging verloopt het token." },
    ],
  },
  audiences: {
    title: "Eén token. Drie partijen.",
    items: [
      {
        kicker: "Voor particulieren",
        title: "Uw adres blijft van u.",
        cta: "Maak een pas",
        points: [
          "Eén adres, één keer opgeslagen en versleuteld.",
          "Elke winkel krijgt een token. Geen kopie.",
          "Geen naam of straat op het pakket.",
          "Elke inzage staat in uw logboek.",
          "Trek een pas op elk moment in.",
        ],
      },
      {
        kicker: "Voor winkels",
        title: "Verzend bestellingen. Bewaar geen adressen.",
        cta: "Lees de docs",
        points: [
          "Bestellingen bevatten een token. Geen adresvelden.",
          "Een datalek legt tokens bloot, geen adressen.",
          "Minder persoonsgegevens om te beveiligen en te controleren.",
          "Twee API-aanroepen. Voor elke winkel, groot of klein.",
          "De klant laat altijd bezorgen op een actueel adres.",
        ],
      },
      {
        kicker: "Voor vervoerders",
        title: "Schone etiketten. Een registratie per deur.",
        cta: "Lees de docs",
        points: [
          "Het etiket is een code en een zone. Minder drukwerk.",
          "Geen persoonsgegevens zichtbaar op straat of in het depot.",
          "Het adres verschijnt in de bezorgapp, voor die ene bezorging.",
          "Elke scan heeft een tijdstempel. Bewijs bij een geschil.",
          "De registratie beschermt de bezorger en de klant.",
        ],
      },
    ],
  },
  chain: {
    title: "Een bezorging doorgeven.",
    lead: "Van winkel naar vervoerder, van vervoerder naar partner, de bezorger aan de deur. Elke overdracht is één verzoek, en nooit voor meer dan de afzender zelf heeft.",
    aria: "AddrPass-film: de bezorgketen",
    guide: "Lees de handleiding",
  },
  who: {
    title: "Wie ziet wat.",
    head: ["Partij", "Heeft", "Kan lezen", "Hoe lang"],
    rows: [
      ["Eigenaar", "Het adres, versleuteld", "Alles, en het logboek", "Tot verwijdering"],
      ["Winkel", "Een token", "Niets, of het bereik dat de eigenaar goedkeurt", "Tot de pas verloopt"],
      ["Vervoerder", "Een token", "Bezorgzone", "Tot de pas verloopt"],
      ["Bezorger", "Een scan in de bezorgapp", "Volledig adres, voor één pakket", "Bezorgvenster"],
      ["Voorbijganger", "Het etiket", "Een code en een zone", "Nooit meer"],
    ],
  },
  scopes: {
    title: "Vier soorten bereik.",
    lead: "Elke pas geeft alleen de velden terug die het bereik toestaat. De ontvanger krijgt niets anders.",
    head: ["Bereik", "Velden", "Typische ontvanger"],
    rows: [
      ["Volledig", "Straat, plaats, postcode, land, telefoon", "Familie en vrienden"],
      ["Bezorging", "Straat, plaats, postcode, land", "Winkels, en bezorgers aan de deur"],
      ["Zone", "Plaats, postcode, land", "Routering en verzendtarieven"],
      ["Verificatie", "Land", "Controle of iemand in aanmerking komt"],
    ],
  },
  spec: {
    title: "Specificatie.",
    rows: [
      ["Token", "Willekeurige waarde van 144 bits, geschikt voor URL's"],
      ["Delen", "Link, QR-code, toestemming bij het afrekenen (OAuth 2.0)"],
      ["Beheer", "Bereik, vervaldatum, leeslimiet, pincode, intrekking"],
      ["Bezorging", "Etiket met code en zone. Scan binnen een bezorgvenster. Verloopt na bezorging."],
      ["Controle", "Logregel per inzage en per scan. Ondertekende webhooks."],
      ["Opslag", "AES-256-GCM, één sleutel per account. Servers in Duitsland."],
      ["API", "REST, OpenAPI 3. SDK voor TypeScript en React."],
      ["Licentie", "Kern onder AGPL-3.0, SDK onder MIT. Zelf hosten met Docker Compose."],
    ],
  },
  pricing: {
    title: "Gratis voor particulieren. Vanaf $\u00a09 per maand.",
    mostUsed: "Meest gekozen",
    plans: [
      { name: "Free", price: "$\u00a00", per: "voor altijd", cta: "Start gratis", points: ["3 adressen", "10 actieve passen", "250 uitlezingen per maand", "3 adresverzoeken, elk 100 antwoorden", "QR-codes, pincode, logboek"] },
      { name: "Pro", price: "$\u00a09", per: "per maand", cta: "Kies Pro", points: ["Onbeperkt adressen en passen", "1.000 uitlezingen per maand", "Webhook bij inzage", "API-sleutels"] },
      { name: "Business", price: "$\u00a049", per: "per maand", cta: "Kies Business", points: ["10.000 uitlezingen per maand", "OAuth-apps voor het afrekenen", "Doorgeven aan vervoerders", "Etiketten en bezorgscans"] },
    ],
  },
  closing: { title: "Eén adres. Ieder een eigen pas.", free: "Gratis. Geen creditcard nodig." },
  footer: { product: "Product", developers: "Ontwikkelaars", company: "Bedrijf", aria: "Voettekst", privacy: "Privacy", credit: ["Een product van ", ". AGPL-3.0."] },
};

export default nl;
