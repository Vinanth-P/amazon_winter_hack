import { defineConfig, type Plugin } from "vite";
import tailwindcss from "@tailwindcss/vite";

function warmSignedIn(): Plugin {
  return {
    name: "warm-signed-in",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        if (!ctx.bundle) return html;
        const files = Object.keys(ctx.bundle);
        const mapJs = files.find((f) => /^assets\/map-view-.*\.js$/.test(f)) || "";
        const mapCss = files.find((f) => /^assets\/map-view-.*\.css$/.test(f)) || "";
        if (!mapJs) return html;
        const api = process.env.VITE_API || "/api";
        const key = process.env.VITE_LOCATION_KEY || "";
        const region = process.env.VITE_LOCATION_REGION || "ap-south-1";
        const base = key ? `https://maps.geo.${region}.amazonaws.com` : "/aws/maps";
        const boot = `<script>try{const q=!location.search&&sessionStorage.getItem("blanket-session"),s=q&&JSON.parse(q);if(s&&s.id&&s.expires-Date.now()>6e4){for(const[r,u]of[["modulepreload",${JSON.stringify(mapJs)}],["stylesheet",${JSON.stringify(mapCss)}]])if(u){const l=document.createElement("link");l.rel=r;l.crossOrigin="";l.href="/"+u;document.head.append(l)}const c=document.documentElement.dataset.theme==="day"?"Light":"Dark",u=${JSON.stringify(base)}+"/v2/styles/Standard/descriptor?color-scheme="+c+"&political-view=IND"+(${JSON.stringify(key)}?"&key="+encodeURIComponent(${JSON.stringify(key)}):""),h={Authorization:"Bearer "+s.id},b={me:fetch(${JSON.stringify(api)}+"/me",{headers:h}),board:fetch(${JSON.stringify(api)}+"/board",{headers:h}),style:{url:u,res:fetch(u)}};b.me.catch(()=>{});b.board.catch(()=>{});b.style.res.catch(()=>{});window.__boot=b}}catch{}</script>`;
        return html.replace("</head>", boot + "</head>");
      },
    },
  };
}

export default defineConfig({
  plugins: [tailwindcss(), warmSignedIn()],
  server: {
    watch: process.env.NO_RELOAD === "1" ? null : { ignored: ["**/.worktrees/**", "**/.plans/**"] },
    proxy: {
      "/api": { target: "http://127.0.0.1:3019", rewrite: (p) => p.slice(4) },
    },
  },
});
