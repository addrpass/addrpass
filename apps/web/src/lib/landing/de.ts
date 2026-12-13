import type { Landing } from "./en";

// A pass is "Freigabe" in German: "Pässe" reads as passports.
const de: Landing = {
  meta: {
    title: "AddrPass. Teilen Sie ein Token, keine Adresse.",
    description:
      "Teilen Sie ein Token, keine Adresse. Ein Token ersetzt Ihre Adresse beim Händler, beim Paketdienst und auf dem Etikett. Der Zusteller scannt es an der Tür. Danach läuft es ab.",
    og: "de_DE",
  },
  nav: {
    main: "Hauptmenü",
    how: "So funktioniert es",
    people: "Privat",
    retailers: "Händler",
    carriers: "Paketdienste",
    pricing: "Preise",
    docs: "Doku",
    signIn: "Anmelden",
    dashboard: "Dashboard",
    create: "Freigabe erstellen",
    start: "Loslegen",
    open: "Menü öffnen",
    close: "Menü schließen",
    language: "Sprache",
  },
  hero: {
    kicker: "Für Privatpersonen, Händler und Paketdienste",
    title: ["Teilen Sie ein Token.", "Keine Adresse."],
    lead: "Ein Token ersetzt Ihre Adresse beim Händler, beim Paketdienst und auf dem Etikett. Der Zusteller scannt es an der Tür. Danach läuft es ab.",
    watch: "Film ansehen",
    free: "Kostenlos. 3 Adressen. Keine Kreditkarte nötig.",
  },
  preview: {
    aria: "Produktvorschau",
    stored: "Gespeichert · Zuhause",
    country: "Niederlande",
    encrypted: "Verschlüsselt gespeichert",
    pass: "Freigabe",
    active: "Aktiv",
    facts: [
      ["Umfang", "Zustellung"],
      ["Endet", "Bei Zustellung"],
      ["Zugriffe", "2 von 5"],
    ],
    log: ["12. Dez. 10:42 · Zusteller 0417 · Scan", "11. Dez. 16:02 · Händler · Token"],
    qr: "QR-Code der Freigabe",
  },
  film: {
    title: "Der Ablauf in einer Minute.",
    film: "Film",
    narrated: "Mit Sprecherstimme",
    captioned: "Mit Untertiteln",
    aria: "AddrPass-Film und Videos zu den Schritten",
  },
  steps: {
    title: "Fünf Schritte.",
    play: "Start",
    step: "Schritt",
    items: [
      { name: "Teilen", line: "Der Inhaber speichert eine Adresse und erstellt eine Freigabe." },
      { name: "Händler", line: "Der Händler speichert ein Token zur Bestellung." },
      { name: "Etikett", line: "Der Paketdienst liest eine Zone. Das Etikett trägt einen Code." },
      { name: "Zustellung", line: "Der Zusteller scannt. Die Adresse erscheint einmal." },
      { name: "Ablauf", line: "Nach der Zustellung läuft das Token ab." },
    ],
  },
  audiences: {
    title: "Ein Token. Drei Beteiligte.",
    items: [
      {
        kicker: "Für Privatpersonen",
        title: "Ihre Adresse bleibt Ihre.",
        cta: "Freigabe erstellen",
        points: [
          "Eine Adresse, einmal gespeichert und verschlüsselt.",
          "Jeder Shop erhält ein Token. Keine Kopie.",
          "Kein Name und keine Straße auf dem Paket.",
          "Jeder Zugriff steht in Ihrem Protokoll.",
          "Freigaben sind jederzeit widerrufbar.",
        ],
      },
      {
        kicker: "Für Händler",
        title: "Bestellungen versenden. Keine Adressen speichern.",
        cta: "Doku lesen",
        points: [
          "Bestellungen enthalten ein Token. Keine Adressfelder.",
          "Ein Datenleck legt Token offen, keine Wohnorte.",
          "Weniger personenbezogene Daten zu sichern und zu prüfen.",
          "Zwei API-Aufrufe. Für Shops jeder Größe.",
          "Geliefert wird immer an die aktuelle Adresse.",
        ],
      },
      {
        kicker: "Für Paketdienste",
        title: "Saubere Etiketten. Ein Nachweis für jede Tür.",
        cta: "Doku lesen",
        points: [
          "Das Etikett besteht aus Code und Zone. Weniger Druck.",
          "Keine personenbezogenen Daten auf der Straße oder im Depot sichtbar.",
          "Die Adresse erscheint in der Zusteller-App, nur für diese Zustellung.",
          "Jeder Scan trägt einen Zeitstempel. Ein Beleg im Streitfall.",
          "Der Nachweis schützt Zusteller und Kunden.",
        ],
      },
    ],
  },
  chain: {
    title: "Eine Zustellung weitergeben.",
    lead: "Vom Händler zum Paketdienst, vom Paketdienst zum Partner, der Zusteller an der Tür. Jede Übergabe ist eine Anfrage, und nie für mehr, als der Absender selbst hat.",
    aria: "AddrPass-Film: die Lieferkette",
    guide: "Anleitung lesen",
  },
  who: {
    title: "Wer sieht was.",
    head: ["Beteiligte", "Hat", "Kann lesen", "Wie lange"],
    rows: [
      ["Inhaber", "Die Adresse, verschlüsselt", "Alles, und das Protokoll", "Bis zur Löschung"],
      ["Händler", "Ein Token", "Nichts, oder den vom Inhaber genehmigten Umfang", "Bis zum Ablauf"],
      ["Paketdienst", "Ein Token", "Zustellzone", "Bis zum Ablauf"],
      ["Zusteller", "Einen Scan in der Zusteller-App", "Vollständige Adresse, für ein Paket", "Zustellfenster"],
      ["Passant", "Das Etikett", "Einen Code und eine Zone", "Nie mehr"],
    ],
  },
  scopes: {
    title: "Vier Stufen der Freigabe.",
    lead: "Jede Freigabe liefert nur die Felder, die ihr Umfang erlaubt. Der Empfänger erhält nichts anderes.",
    head: ["Umfang", "Felder", "Typischer Empfänger"],
    rows: [
      ["Vollständig", "Straße, Ort, Postleitzahl, Land, Telefon", "Familie und Freunde"],
      ["Zustellung", "Straße, Ort, Postleitzahl, Land", "Händler, und Zusteller an der Tür"],
      ["Zone", "Ort, Postleitzahl, Land", "Routenplanung und Versandpreise"],
      ["Prüfung", "Land", "Prüfung der Berechtigung"],
    ],
  },
  spec: {
    title: "Spezifikation.",
    rows: [
      ["Token", "Zufallswert mit 144 Bit, URL-sicher"],
      ["Teilen", "Link, QR-Code, Zustimmung an der Kasse (OAuth 2.0)"],
      ["Kontrolle", "Umfang, Ablauf, Zugriffslimit, PIN, Widerruf"],
      ["Zustellung", "Etikett mit Code und Zone. Scan im Zustellfenster. Ablauf bei Zustellung."],
      ["Nachweis", "Protokolleintrag pro Zugriff und pro Scan. Signierte Webhooks."],
      ["Speicherung", "AES-256-GCM, ein Schlüssel pro Konto. Server in Deutschland."],
      ["API", "REST, OpenAPI 3. SDK für TypeScript und React."],
      ["Lizenz", "Kern unter AGPL-3.0, SDK unter MIT. Selbst betreiben mit Docker Compose."],
    ],
  },
  pricing: {
    title: "Kostenlos für Privatpersonen. Ab 9\u00a0$ im Monat.",
    mostUsed: "Am häufigsten gewählt",
    plans: [
      { name: "Free", price: "0\u00a0$", per: "für immer", cta: "Kostenlos starten", points: ["3 Adressen", "10 aktive Freigaben", "250 Abrufe im Monat", "3 Adressanfragen mit je 100 Antworten", "QR-Codes, PIN, Zugriffsprotokoll"] },
      { name: "Pro", price: "9\u00a0$", per: "pro Monat", cta: "Pro wählen", points: ["Unbegrenzt Adressen und Freigaben", "1.000 Abrufe im Monat", "Webhook bei Zugriff", "API-Schlüssel"] },
      { name: "Business", price: "49\u00a0$", per: "pro Monat", cta: "Business wählen", points: ["10.000 Abrufe im Monat", "OAuth-Apps für die Kasse", "Weitergabe an Paketdienste", "Etiketten und Zustellscans"] },
    ],
  },
  closing: { title: "Eine Adresse. Viele Freigaben.", free: "Kostenlos. Keine Kreditkarte nötig." },
  footer: { product: "Produkt", developers: "Entwickler", company: "Unternehmen", aria: "Fußzeile", privacy: "Datenschutz", credit: ["Ein Produkt von ", ". AGPL-3.0."] },
};

export default de;
