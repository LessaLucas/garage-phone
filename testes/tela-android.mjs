// Desenho original usado somente pelo simulador.
export function inicio(hora, ativo) {
  const apps = ["Telefone", "Fotos", "Câmera", "Ajustes"];
  return `<defs><linearGradient id="ceu" x2="0" y2="1"><stop stop-color="#21455b"/><stop offset=".55" stop-color="#f29878"/><stop offset="1" stop-color="#eee298"/></linearGradient></defs>
  <rect width="720" height="1280" fill="url(#ceu)"/><circle cx="510" cy="570" r="92" fill="#ffda95"/>
  <path d="M0 720 158 549 377 666 598 536 720 628V1280H0Z" fill="#a45a58"/>
  <path d="M0 578 228 716 344 627 570 745 720 693V1280H0Z" fill="#554056"/>
  <path d="M0 858 140 731 355 833 590 646 720 733V1280H0Z" fill="#302d42"/>
  <g fill="white" text-anchor="middle"><text x="360" y="263" font-size="154" font-weight="300">${hora}</text>
  <text x="360" y="322" font-size="32">Android 15</text>
  ${apps.map((nome, i) => `<g transform="translate(${120 + i * 160},1044)"><circle r="56" fill="${["#378e62", "#d06248", "#3f6baf", "#74778a"][i]}"/><text y="17" font-size="48">${nome[0]}</text><text y="103" font-size="25">${nome}</text></g>`).join("")}
  <rect x="240" y="1247" width="240" height="9" rx="5"/>
  ${ativo ? '<rect x="90" y="570" width="540" height="140" rx="40" fill="#17191c"/><text x="360" y="650" font-size="34">Comando simulado</text>' : ""}
  </g>`;
}
