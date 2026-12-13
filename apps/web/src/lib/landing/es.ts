import type { Landing } from "./en";

const es: Landing = {
  meta: {
    title: "AddrPass. Comparta un token, no una dirección.",
    description:
      "Comparta un token, no una dirección. Un token sustituye su dirección en la tienda, en el transportista y en la etiqueta. El repartidor lo escanea en la puerta. Después caduca.",
    og: "es_ES",
  },
  nav: {
    main: "Menú principal",
    how: "Cómo funciona",
    people: "Particulares",
    retailers: "Tiendas",
    carriers: "Transportistas",
    pricing: "Precios",
    docs: "Docs",
    signIn: "Iniciar sesión",
    dashboard: "Panel",
    create: "Crear un pase",
    start: "Crear un pase",
    open: "Abrir el menú",
    close: "Cerrar el menú",
    language: "Idioma",
  },
  hero: {
    kicker: "Para particulares, tiendas y transportistas",
    title: ["Comparta un token.", "No una dirección."],
    lead: "Un token sustituye su dirección en la tienda, en el transportista y en la etiqueta. El repartidor lo escanea en la puerta. Después caduca.",
    watch: "Ver el vídeo",
    free: "Gratis. 3 direcciones. Sin tarjeta.",
  },
  preview: {
    aria: "Vista previa del producto",
    stored: "Guardada · Casa",
    country: "Países Bajos",
    encrypted: "Guardada con cifrado",
    pass: "Pase",
    active: "Activo",
    facts: [
      ["Alcance", "Entrega"],
      ["Caduca", "Con la entrega"],
      ["Accesos", "2 de 5"],
    ],
    log: ["12 dic 10:42 · Repartidor 0417 · escaneo", "11 dic 16:02 · Tienda · token"],
    qr: "Código QR del pase",
  },
  film: {
    title: "El proceso en un minuto.",
    film: "Vídeo",
    narrated: "Con narración",
    captioned: "Con subtítulos",
    aria: "Vídeo de AddrPass y vídeos de cada paso",
  },
  steps: {
    title: "Cinco pasos.",
    play: "Ver",
    step: "paso",
    items: [
      { name: "Compartir", line: "El titular guarda una dirección y crea un pase." },
      { name: "Tienda", line: "La tienda guarda un token con el pedido." },
      { name: "Etiqueta", line: "El transportista lee una zona. La etiqueta lleva un código." },
      { name: "Entrega", line: "El repartidor escanea. La dirección aparece una sola vez." },
      { name: "Caducidad", line: "Tras la entrega, el token caduca." },
    ],
  },
  audiences: {
    title: "Un token. Tres partes.",
    items: [
      {
        kicker: "Para particulares",
        title: "Su dirección sigue siendo suya.",
        cta: "Crear un pase",
        points: [
          "Una dirección, guardada una vez y cifrada.",
          "Cada tienda recibe un token. No una copia.",
          "Sin nombre ni calle en el paquete.",
          "Cada acceso aparece en su registro.",
          "Revoque un pase en cualquier momento.",
        ],
      },
      {
        kicker: "Para tiendas",
        title: "Envíe pedidos. No guarde direcciones.",
        cta: "Leer la documentación",
        points: [
          "Los pedidos contienen un token. Sin campos de dirección.",
          "Una filtración expone tokens, no domicilios.",
          "Menos datos personales que proteger y auditar.",
          "Dos llamadas a la API. Para tiendas de cualquier tamaño.",
          "El cliente siempre recibe en una dirección actualizada.",
        ],
      },
      {
        kicker: "Para transportistas",
        title: "Etiquetas limpias. Un registro en cada puerta.",
        cta: "Leer la documentación",
        points: [
          "La etiqueta es un código y una zona. Menos que imprimir.",
          "Ningún dato personal visible en la calle ni en el almacén.",
          "La dirección aparece en la aplicación de reparto, solo para esa entrega.",
          "Cada escaneo lleva fecha y hora. Una prueba en caso de disputa.",
          "El registro protege al repartidor y al cliente.",
        ],
      },
    ],
  },
  chain: {
    title: "Ceder una entrega.",
    lead: "De la tienda al transportista, del transportista al colaborador, el repartidor en la puerta. Cada cesión es una sola solicitud, y nunca por más de lo que tiene quien la cede.",
    aria: "Vídeo de AddrPass: la cadena de entrega",
    guide: "Leer la guía",
  },
  who: {
    title: "Quién ve qué.",
    head: ["Parte", "Tiene", "Puede leer", "Durante cuánto tiempo"],
    rows: [
      ["Titular", "La dirección, cifrada", "Todo, y el registro", "Hasta que se elimine"],
      ["Tienda", "Un token", "Nada, o el alcance que aprobó el titular", "Hasta que caduque"],
      ["Transportista", "Un token", "La zona de entrega", "Hasta que caduque"],
      ["Repartidor", "Un escaneo en la aplicación de reparto", "La dirección completa, para un paquete", "Franja de entrega"],
      ["Transeúnte", "La etiqueta", "Un código y una zona", "Nunca más que eso"],
    ],
  },
  scopes: {
    title: "Cuatro alcances.",
    lead: "Cada pase devuelve solo los campos que permite su alcance. El destinatario no recibe nada más.",
    head: ["Alcance", "Campos devueltos", "Destinatario habitual"],
    rows: [
      ["Completo", "Calle, ciudad, código postal, país, teléfono", "Familia y amigos"],
      ["Entrega", "Calle, ciudad, código postal, país", "Tiendas, y repartidores en la puerta"],
      ["Zona", "Ciudad, código postal, país", "Rutas del transportista y tarifas de envío"],
      ["Verificación", "País", "Comprobación de requisitos"],
    ],
  },
  spec: {
    title: "Especificaciones.",
    rows: [
      ["Token", "Valor aleatorio de 144 bits, apto para URL"],
      ["Compartir", "Enlace, código QR, consentimiento al pagar (OAuth 2.0)"],
      ["Control", "Alcance, caducidad, límite de accesos, PIN, revocación"],
      ["Entrega", "Etiqueta con código y zona. Escaneo dentro de una franja de entrega. Caduca con la entrega."],
      ["Auditoría", "Una entrada en el registro por acceso y por escaneo. Webhooks firmados."],
      ["Almacenamiento", "AES-256-GCM, una clave por cuenta. Servidores en Alemania."],
      ["API", "REST, OpenAPI 3. SDK para TypeScript y React."],
      ["Licencia", "Núcleo con AGPL-3.0, SDK con MIT. Alojamiento propio con Docker Compose."],
    ],
  },
  pricing: {
    title: "Gratis para particulares. Desde 9 $ al mes.",
    mostUsed: "El más elegido",
    plans: [
      { name: "Free", price: "0 $", per: "para siempre", cta: "Empezar gratis", points: ["3 direcciones", "10 pases activos", "250 lecturas al mes", "3 solicitudes de dirección, 100 respuestas cada una", "Códigos QR, PIN, registro de accesos"] },
      { name: "Pro", price: "9 $", per: "al mes", cta: "Elegir Pro", points: ["Direcciones y pases ilimitados", "1000 lecturas al mes", "Webhook en cada acceso", "Claves de API"] },
      { name: "Business", price: "49 $", per: "al mes", cta: "Elegir Business", points: ["10 000 lecturas al mes", "Aplicaciones OAuth para el pago", "Cesión a transportistas", "Etiquetas y escaneos de entrega"] },
    ],
  },
  closing: { title: "Una dirección. Muchos pases.", free: "Gratis. Sin tarjeta." },
  footer: { product: "Producto", developers: "Desarrolladores", company: "Empresa", aria: "Pie de página", privacy: "Privacidad", credit: ["Un producto de ", ". AGPL-3.0."] },
};

export default es;
