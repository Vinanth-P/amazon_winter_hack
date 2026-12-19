// The scene takes its sky and light from the selected theme.
export function Delivery() {
  return <svg className="delivery" viewBox="0 0 820 580" aria-hidden="true">
    <defs>
      <radialGradient id="haze">
        <stop stopColor="var(--sky)" />
        <stop offset="1" stopColor="var(--sky)" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="beam">
        <stop stopColor="#ffe39a" stopOpacity=".65" />
        <stop offset="1" stopColor="#ffe39a" stopOpacity="0" />
      </linearGradient>
      <pattern id="lights" width="29" height="42" patternUnits="userSpaceOnUse">
        <path fill="#ffcb78" d="M5 8h4v7H5zm16 23h3v5h-3z" />
        <path fill="#c9b58b" d="M18 8h4v7h-4zM5 30h4v6H5z"/>
      </pattern>
      <g id="tree">
        <path fill="#324e3b" d="M0 0q-1-31-24-44l-3-9 23 19-3-57h9l1 48 20-19-2 10Q4-35 7 0"/>
        <path fill="#587451" d="M-11-39C-71-35-68-92-44-97Q-45-138-13-133C7-167 47-132 39-104Q77-79 39-54Q18-42-11-39"/>
        <path fill="#789065" d="M-52-66q-15-22 8-31-1-38 31-36 17-23 37-4-26-2-28 27-24-8-28 20-16 5-20 24"/>
        <path fill="none" stroke="#344e3a" strokeWidth="4" d="M0-32l-6-74m5 39 24-25M-3-72l-23-17"/>
      </g>
      <g id="wheel">
        <circle r="49" fill="#252b23" /><circle r="33" fill="#aeae93"/>
        <circle r="26" fill="#46574a" stroke="#eee2c7" strokeWidth="3"/>
        <path d="M-26 0h52M0-26v52M-18-18l36 36m0-36-36 36" stroke="#c1c5ad" strokeWidth="5"/>
        <circle r="10" fill="#e3e2ce"/>
      </g>
    </defs>
    <ellipse cx="480" cy="319" rx="475" ry="340" fill="url(#haze)"/>
    <circle cx="560" cy="132" r="85" fill="var(--orb)" opacity=".06"/>
    <circle cx="560" cy="132" r="66" fill="var(--orb)" opacity=".12"/>
    <circle cx="560" cy="132" r="53" fill="var(--orb)"/>
    <g fill="var(--orb)">
      {Array.from({length:55},(_,i)=><circle key={i} cx={82+i*137%722} cy={26+i*i*47%310} r={i%3*.65+.7} opacity=".7"/>)}
      {[ [231,118],[434,66],[704,119],[101,262],[477,194],[319,41] ].map(([x,y])=><path key={x} transform={`translate(${x} ${y})`} d="M0-8 1-1 6 0 1 1 0 8-1 1-6 0-1-1Z"/>)}
    </g>
    <path fill="#c7cdb2" opacity=".26" d="M379 159h209q-18-10-57-9-27-25-48-8-38-5-49 11zm206-65h165l-35-6q-28-20-55-4l-34 3zm-463 85h130q-12-9-42-9-19-23-47 1z"/>
    {Array.from({length:28},(_,i)=>{
      const h=44+i*71%105, x=48+i*30;
      return <g key={i} transform={`translate(${x} ${439-h})`} opacity={Math.min(1,i/7)}>
        <path fill={i%2?"#87997b":"#647d61"} d={`M0 0h7v-9h13v9h14v${h}H0Z`}/>
        <rect width="29" height={h} fill="url(#lights)" opacity=".62"/>
      </g>
    })}
    {/* India Gate */}
    <g transform="translate(586 209)" fill="#bd7757">
      <path fill="#6a4960" d="M-16 220V84h22V40h18V13h83l19 12v26l15 9v160h-36V126H20v94Z"/>
      <path fill="#e29a62" fillRule="evenodd" d="M-16 220V83H1V39h17V16h88v23h14v44h17v137H87v-82a27 27 0 0 0-54 0v82ZM34 16V6h52v10Z"/>
      <path d="M-16 219V90h153v130H94v-81a34 34 0 0 0-68 0v81Zm18-157h117v12H2zM18 23h88v11H18z"/>
      <path fill="#ffc67a" d="M-22 78h164v7H-22zm16-41h132v6H-6zm-7 78h28v72h-28zm117 0h28v72h-28z"/>
      <path fill="#815464" d="M-7 120H9v62H-7zm117 0h16v62h-16zM-20 190h40v29h-40zm121 0h40v29h-40z"/>
      <text x="60" y="58" fill="#693b40" fontSize="11" textAnchor="middle" letterSpacing="3">INDIA</text>
    </g>
    <use href="#tree" transform="translate(161 441) scale(.95)"/>
    <use href="#tree" transform="translate(759 444) scale(1.37)"/>
    <use href="#tree" transform="translate(551 438) scale(.56)"/>
    <path fill="#415c43" d="M59 450q27-35 56-18 40-42 90-11 113-25 248 5 94-33 159 1 65-18 93 0 50-36 114 3v40H45Z"/>
    <ellipse fill="#697f61" cx="425" cy="487" rx="397" ry="42"/>
    <path stroke="#b1ba95" strokeWidth="4" strokeLinecap="round" d="M18 478h133m432 4h197M102 501h66m410 25h71m-408 13h128"/>
    <ellipse cx="380" cy="505" rx="241" ry="15" fill="#324637"/>
    <path fill="url(#beam)" d="M519 325 817 356v122l-298-126Z"/>
    <use href="#wheel" x="249" y="459"/><use href="#wheel" x="510" y="459"/>
    <g stroke="#263a2a" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
      <path fill="#426e50" d="M507 454 473 340l-27 1 25 115Z"/>
      <path fill="#96ad77" d="M455 433q57-65 108 0l-7 6q-45-30-96 6Z"/>
      <path fill="#4e805c" d="M189 451q-6-70 44-81l98-1 32 65h76q21-12 17-37l-18-60 47-3q59 64-6 125H337l-29-24Z"/>
      <path fill="#aebc89" d="M181 439q0-52 66-55h48q43 4 46 57l-6 12H183Z"/>
      <path stroke="#517b55" d="M226 407h48m-57 12h49m-42 12h34"/>
      <path fill="#ff6748" d="M180 398h22v18h-26Z"/>
      <path fill="#354437" d="M194 355h153q16 12-2 24H193q-19-12 1-24Z"/>
      <path fill="#a1b58c" d="M429 326q36-15 83-9v37h-45l-38-13Z"/>
      <ellipse cx="513" cy="335" rx="10" ry="19" fill="#ffdf87"/>
      <path fill="none" d="m472 326 5-40 12-7"/>
      <ellipse cx="494" cy="278" rx="11" ry="8" fill="#d4d6b5"/>
      {/* Carrier */}
      <path fill="#53654d" d="M286 334q4 38 41 38l58-1-14 53h39l23-61q6-20-25-27l-57-17Z"/>
      <path fill="#f7f1d9" d="M375 407h31q17 12 29 12l1 13h-68Z"/>
      <path fill="#f39856" d="M343 211h40l-8 39h-38Z"/>
      <path fill="#ff793c" d="M353 222q-54-1-66 52l-14 62q38 15 88 5l16-97Z"/>
      <path fill="#cb4229" stroke="none" d="M305 279q-3 41 58 39l-4 21q-40 6-69-2Z"/>
      <path fill="#ffb375" d="M342 164h52l7 25 8 10-10 4q-1 28-40 15l-22-21Z"/>
      <path fill="#304739" d="M324 174q-3 29 27 38l15-27 23-19Z"/>
      <path fill="#658c5c" d="M323 199c-29-70 58-91 77-41l14 12-51 9-9 24Z"/>
      <path fill="none" stroke="#e6e3c7" d="M326 169q2-25 31-29"/>
      <circle cx="347" cy="188" r="8" fill="#445e48"/>
      <path fill="none" d="m353 198 21 22m14-34v2"/>
      <path fill="#f94933" d="M365 224c-53 11-66-53-133-2l-24-3 12 24c45 10 49-42 107-6l46 9 7-21Z"/>
      <path fill="#ffd56a" d="M327 213q23 17 53 7l4 20q-41 14-64-8Z"/>
      <path fill="#354937" d="m424 307 21 4 12 16-12 10-31-8Z"/>
      <path fill="#ff8c40" d="M353 253q-24-8-29 15t43 48l50 17 14-29-51-20-15-20"/>
      <path stroke="#ffcc85" d="m372 286-14 24m31-17-12 24"/>
      {/* Folded blankets and straps */}
      {["#ec5c43","#ffc95e","#779b6c"].map((fill,i)=><g key={fill} transform={`translate(151 ${326-i*34})`}>
        <rect width="134" height="34" rx="15" fill={fill}/>
        <path strokeWidth="3" fill="none" d="M31 17H15q-6-2 0-6h21m65 7h31"/>
      </g>)}
      <path fill="#4c5740" d="M189 254h12v102h-12zm55 0h12v102h-12Z"/>
    </g>
  </svg>
}
