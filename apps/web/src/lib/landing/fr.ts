import type { Landing } from "./en";

// A no-break space ( ) stands before the dollar sign and inside numbers.
const fr: Landing = {
  meta: {
    title: "AddrPass. Partagez un jeton, pas une adresse.",
    description:
      "Partagez un jeton, pas une adresse. Un jeton remplace votre adresse chez le commerçant, chez le transporteur et sur l’étiquette. Le livreur le scanne à la porte. Puis il expire.",
    og: "fr_FR",
  },
  nav: {
    main: "Menu principal",
    how: "Fonctionnement",
    people: "Particuliers",
    retailers: "Commerçants",
    carriers: "Transporteurs",
    pricing: "Tarifs",
    docs: "Docs",
    signIn: "Connexion",
    dashboard: "Tableau de bord",
    create: "Créer un pass",
    start: "Créer un pass",
    open: "Ouvrir le menu",
    close: "Fermer le menu",
    language: "Langue",
  },
  hero: {
    kicker: "Pour les particuliers, les commerçants et les transporteurs",
    title: ["Partagez un jeton.", "Pas une adresse."],
    lead: "Un jeton remplace votre adresse chez le commerçant, chez le transporteur et sur l’étiquette. Le livreur le scanne à la porte. Puis il expire.",
    watch: "Voir le film",
    free: "Gratuit. 3 adresses. Sans carte bancaire.",
  },
  preview: {
    aria: "Aperçu du produit",
    stored: "Enregistrée · Domicile",
    country: "Pays-Bas",
    encrypted: "Stockée chiffrée",
    pass: "Pass",
    active: "Actif",
    facts: [
      ["Portée", "Livraison"],
      ["Expire", "À la livraison"],
      ["Accès", "2 sur 5"],
    ],
    log: ["12 déc. 10:42 · Livreur 0417 · scan", "11 déc. 16:02 · Commerçant · jeton"],
    qr: "Code QR du pass",
  },
  film: {
    title: "Le parcours en une minute.",
    film: "Film",
    narrated: "Avec voix off",
    captioned: "Sous-titré",
    aria: "Film AddrPass et vidéos des étapes",
  },
  steps: {
    title: "Cinq étapes.",
    play: "Lire",
    step: "étape",
    items: [
      { name: "Partage", line: "Le titulaire enregistre une adresse et crée un pass." },
      { name: "Commerçant", line: "Le commerçant garde un jeton avec la commande." },
      { name: "Étiquette", line: "Le transporteur lit une zone. L’étiquette porte un code." },
      { name: "Livraison", line: "Le livreur scanne. L’adresse apparaît une seule fois." },
      { name: "Expiration", line: "Après la livraison, le jeton expire." },
    ],
  },
  audiences: {
    title: "Un jeton. Trois acteurs.",
    items: [
      {
        kicker: "Pour les particuliers",
        title: "Votre adresse reste la vôtre.",
        cta: "Créer un pass",
        points: [
          "Une adresse, enregistrée une fois et chiffrée.",
          "Chaque boutique reçoit un jeton. Pas une copie.",
          "Ni nom ni rue sur le colis.",
          "Chaque accès figure dans votre journal.",
          "Un pass se révoque à tout moment.",
        ],
      },
      {
        kicker: "Pour les commerçants",
        title: "Expédiez. Sans stocker d’adresses.",
        cta: "Lire la documentation",
        points: [
          "Les commandes contiennent un jeton. Aucun champ d’adresse.",
          "Une fuite expose des jetons, pas des domiciles.",
          "Moins de données personnelles à protéger et à auditer.",
          "Deux appels d’API. Quelle que soit la taille de la boutique.",
          "Le client est toujours livré à une adresse à jour.",
        ],
      },
      {
        kicker: "Pour les transporteurs",
        title: "Des étiquettes nettes. Une trace à chaque porte.",
        cta: "Lire la documentation",
        points: [
          "L’étiquette porte un code et une zone. Moins d’impression.",
          "Aucune donnée personnelle visible dans la rue ou au dépôt.",
          "L’adresse apparaît dans l’application du livreur, pour cette livraison.",
          "Chaque scan est horodaté. Une preuve en cas de litige.",
          "Cette trace protège le livreur et le client.",
        ],
      },
    ],
  },
  chain: {
    title: "Transmettre une livraison.",
    lead: "Du commerçant au transporteur, du transporteur au partenaire, le livreur à la porte. Chaque transmission est une seule requête, jamais pour plus que ce que détient l’expéditeur.",
    aria: "Film AddrPass : la chaîne de livraison",
    guide: "Lire le guide",
  },
  who: {
    title: "Qui voit quoi.",
    head: ["Acteur", "Détient", "Peut lire", "Pendant combien de temps"],
    rows: [
      ["Titulaire", "L’adresse, chiffrée", "Tout, et le journal", "Jusqu’à la suppression"],
      ["Commerçant", "Un jeton", "Rien, ou la portée approuvée par le titulaire", "Jusqu’à l’expiration"],
      ["Transporteur", "Un jeton", "La zone de livraison", "Jusqu’à l’expiration"],
      ["Livreur", "Un scan dans l’application de livraison", "L’adresse complète, pour un colis", "Créneau de livraison"],
      ["Passant", "L’étiquette", "Un code et une zone", "Jamais plus"],
    ],
  },
  scopes: {
    title: "Quatre portées.",
    lead: "Chaque pass ne renvoie que les champs autorisés par sa portée. Le destinataire ne reçoit rien d’autre.",
    head: ["Portée", "Champs renvoyés", "Destinataire type"],
    rows: [
      ["Complète", "Rue, ville, code postal, pays, téléphone", "Famille et amis"],
      ["Livraison", "Rue, ville, code postal, pays", "Commerçants, et livreurs à la porte"],
      ["Zone", "Ville, code postal, pays", "Acheminement et devis de transport"],
      ["Vérification", "Pays", "Contrôle d’éligibilité"],
    ],
  },
  spec: {
    title: "Spécifications.",
    rows: [
      ["Jeton", "Valeur aléatoire de 144 bits, compatible avec les URL"],
      ["Partage", "Lien, code QR, consentement au paiement (OAuth 2.0)"],
      ["Contrôle", "Portée, expiration, limite d’accès, code PIN, révocation"],
      ["Livraison", "Étiquette avec code et zone. Scan pendant un créneau de livraison. Expiration à la livraison."],
      ["Audit", "Une entrée de journal par accès et par scan. Webhooks signés."],
      ["Stockage", "AES-256-GCM, une clé par compte. Serveurs en Allemagne."],
      ["API", "REST, OpenAPI 3. SDK pour TypeScript et React."],
      ["Licence", "Cœur sous AGPL-3.0, SDK sous MIT. Auto-hébergement avec Docker Compose."],
    ],
  },
  pricing: {
    title: "Gratuit pour les particuliers. À partir de 9 $ par mois.",
    mostUsed: "Le plus choisi",
    plans: [
      { name: "Free", price: "0 $", per: "pour toujours", cta: "Commencer gratuitement", points: ["3 adresses", "10 pass actifs", "250 lectures par mois", "3 demandes d’adresse, 100 réponses chacune", "Codes QR, code PIN, journal d’accès"] },
      { name: "Pro", price: "9 $", per: "par mois", cta: "Choisir Pro", points: ["Adresses et pass illimités", "1 000 lectures par mois", "Webhook à chaque accès", "Clés d’API"] },
      { name: "Business", price: "49 $", per: "par mois", cta: "Choisir Business", points: ["10 000 lectures par mois", "Applications OAuth pour le paiement", "Transmission aux transporteurs", "Étiquettes et scans de livraison"] },
    ],
  },
  closing: { title: "Une adresse. Plusieurs pass.", free: "Gratuit. Sans carte bancaire." },
  footer: { product: "Produit", developers: "Développeurs", company: "Entreprise", aria: "Pied de page", privacy: "Confidentialité", credit: ["Un produit ", ". AGPL-3.0."] },
};

export default fr;
