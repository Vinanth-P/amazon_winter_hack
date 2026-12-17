// Original vector artwork for the Delhi network.
export function Emblem() {
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path
        d="M8 26 39 15l4 16c1 3-1 6-4 7l-24 7C6 47 1 34 8 26"
        fill="#3285ec"
      />
      <path
        d="m10 16 27-8 5 13c1 4-1 6-4 7l-25 8C4 38 0 21 10 16"
        fill="#76c3ff"
        stroke="#0d2036"
        strokeWidth="2"
      />
      <path
        d="M9 10 32 3c11-3 15 12 6 15l-24 8C4 29-1 14 9 10Z"
        fill="#f1faff"
        stroke="#0d2036"
        strokeWidth="2"
      />
      <path
        d="M14 25c7-3 4-16-4-15m-1 6c-2 4 5 6 4 2M20 30l17-5m-15 13 16-5"
        stroke="#0d2036"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
export function Skyline() {
  return (
    <svg className="sky" viewBox="0 0 240 190" fill="none" aria-hidden="true">
      <circle cx="159" cy="76" r="47" fill="var(--moon)" />
      <g fill="#bbddff" className="stars">
        <path d="m90 21 1 5 4 1-4 1-1 5-1-5-4-1 4-1zM210 43l1 4 4 1-4 1-1 4-1-4-4-1 4-1z" />
        <circle cx="23" cy="21" r="1.3" />
        <circle cx="190" cy="19" r="1.5" />
        <circle cx="114" cy="13" r="1.2" />
      </g>
      <path
        d="M0 72h58m-16-5h58m102 18h40M131 36h47"
        stroke="#8ecbff"
        strokeLinecap="round"
        opacity=".45"
      />
      <path
        d="M28 43q6-3 12 3 3-7 11-6m5-12q6-1 10 4 4-5 9-4m-7 25q4-1 8 3 3-5 7-4"
        stroke="#b2daf9"
        strokeWidth="1.6"
      />
      <path
        d="M0 113h16V98h13V81h19v34h13V98h18v12h15v-9h55v15h20V82h11v20h18V93h20v19h22v70H0"
        fill="#436b92"
      />
      <g fill="#294667">
        <path d="M0 105q13-18 26 0 14-1 17 10 24-15 42 7l45 5q10-22 29-10 19-17 34 1 12-13 24-7 8-17 23-12v65H0" />
        <path d="M191 114l4-53h6l4 53m-12-52h10v-4l-5-11-5 11zM18 112V88h32v24M20 90q-6-11 14-23 20 12 14 23" />
      </g>
      <g fill="#9dccfb" stroke="#16273d" strokeWidth="1.4">
        <path
          fillRule="evenodd"
          d="M80 153V88l6-6V64h7V54h15l5-7h16l5 7h15v10h7v18l6 6v65h-25v-33c0-30-32-30-32 0v33z"
        />
        <path
          d="M76 82h90v7H76zm9-19h72v6H85zM82 131h21v19H82zm57 0h21v19h-21z"
          fill="#558ac0"
        />
        <path d="M90 95v31m61-31v31M99 95v31m44-31v31M91 74h60" />
        <path d="M101 130v-12a20 23 0 1 1 40 0v12" fill="none" />
      </g>
      <path
        fill="#203552"
        d="M0 127q33-16 62 4 15-4 28 9h58q14-12 31-7 16-22 61-14v71H0"
      />
      <path d="M0 147q36-23 92-3h60q55-20 88-4v50H0" fill="var(--rail-bg)" />
      <path d="M105 144h32l62 46H29" fill="#314a69" />
      <path stroke="#c5e1fb" strokeDasharray="5 6" d="M119 146l-6 44" />
    </svg>
  );
}
export function Jacket() {
  return (
    <svg
      viewBox="0 0 100 82"
      className="drawing"
      aria-hidden="true"
      stroke="#16273e"
      strokeWidth="2"
      strokeLinejoin="round"
    >
      <path
        d="M35 14 41 7h18l6 7 16 7 12 40-13 4-11-24 2 32H29l2-32-11 24-13-4 12-40Z"
        fill="#8bc6ff"
      />
      <path d="M35 14 50 24l15-10-6-7H41Z" fill="#c8e9ff" />
      <path
        d="M50 24v49M29 68h42M31 32h38M31 43h38M32 55h36M9 55l14 4m54 0 14-4M36 60l7-9m21 9-7-9M30 21l1 20m39-20-1 20"
        fill="none"
      />
    </svg>
  );
}
export function Drawing({ i }: { i: number }) {
  return (
    <svg
      aria-hidden="true"
      className="drawing"
      viewBox="0 0 100 82"
      strokeLinejoin="round"
      strokeLinecap="round"
      strokeWidth="1.9"
      stroke="#16273e"
    >
      <ellipse
        fill="#152337"
        opacity=".08"
        stroke="none"
        cx="50"
        cy="71"
        rx="39"
        ry="5"
      />
      {i === 0 ? (
        <>
          {["#589ce7", "#f1f8ff", "#90cdff"].map((c, j) => (
            <g
              key={j}
              transform={
                "translate(" + (j === 1 ? -3 : 0) + " " + (34 - j * 15) + ")"
              }
            >
              <path fill={c} d="M17 19 52 6l34 9v14L52 41 16 34Q5 28 17 19Z" />
              <path fill={c} d="M16 19l35 8q-8 6 1 14l-36-7q-11-6 0-15Z" />
              <path
                fill="#f3faff"
                d="m51 27 35-12q9 5 0 14L52 41q-10-6-1-14Z"
              />
              <path d="m53 33 32-11M19 25l22 5" fill="none" />
              {j === 2 && (
                <path
                  d="m31 14 34 8m-28-10 33 8M35 23 69 11M41 25 75 13"
                  stroke="#285487"
                  strokeWidth="1.4"
                />
              )}
            </g>
          ))}
        </>
      ) : i === 1 ? (
        <>
          <path d="M14 24 50 9l35 14v37L49 75 14 60Z" fill="#ffca89" />
          <path d="m49 39 36-16v37L49 75Z" fill="#d98a48" />
          <path
            d="m14 24 35 15v36M33 16l35 14v14l-9 4V34L24 20Z"
            fill="#fff2da"
          />
          <path d="m21 43 18 8v11l-18-8Z" fill="#fff9ef" />
          <path d="M25 49l10 4" />
          <circle cx="78" cy="21" r="14" fill="#fff8ed" />
          <path d="M78 12v10l6 3" fill="none" strokeWidth="2.6" />
        </>
      ) : i === 2 ? (
        <>
          <path d="m7 56 2-34 48-6 5 42-52 6Z" fill="#6eb8f8" />
          <path d="m57 26 17 1 15 15 4 16-36 6z" fill="#fff2de" />
          <path d="m63 31 10 1 10 10-19 1z" fill="#f9fcff" />
          <path d="M9 55 56 50m11 0h5M5 68h8m-9-29h12M1 46h20" />
          <path
            d="M34 44c-1-1-13-6-10-13q4-6 10 0 6-8 10-2 3 6-10 15"
            fill="#fff6ec"
          />
          {[26, 76].map((x) => (
            <g key={x}>
              <circle cx={x} cy="61" r="10" fill="#214770" />
              <circle cx={x} cy="61" r="4.5" fill="#e1f2ff" />
            </g>
          ))}
        </>
      ) : (
        <>
          <path
            d="M49 46C38 37 20 26 30 14q9-10 19 2 13-14 22-1 8 11-22 31Z"
            fill="#ff776f"
          />
          <path
            d="M7 55 23 39l14 7 20 1q10 2 5 9l22-12q8-4 9 4L62 69l-14 3-26-5Z"
            fill="#ffc9a6"
          />
          <path d="m39 56 23 0M18 40l17 29-12 7L6 48Z" fill="#6bb8fa" />
          <path
            d="m17 18-8-3m9 13h-8m71-4 8-4m-8-7 4-7"
            stroke="#7fb9f5"
            strokeWidth="3"
          />
        </>
      )}
    </svg>
  );
}
