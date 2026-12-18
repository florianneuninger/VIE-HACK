// tailwind.config.js (Tailwind v3)
module.exports = {
  theme: {
    extend: {
      colors: {
        canvas: "#f4f4f5",
        surface: { DEFAULT: "#fff", muted: "#eaeaec" },
        ink: { DEFAULT: "#1a1c21", muted: "#565b60", subtle: "#6a6f74" },
        border: { DEFAULT: "#1a1c211a", strong: "#1a1c2138" },
        accent: { DEFAULT: "#1a1c21", ink: "#ffffff" },
        inverse: { DEFAULT: "#1a1c21", ink: "#f4f4f5" },
        tile: {
          olive: "#3f3d33", sky: "#bccbdb", sand: "#d6d1c4", petrol: "#1e4a55",
          sage: "#c3cdc6", graphite: "#2b2d31", mist: "#dfe4e3",
        },
      },
      fontFamily: {
        sans: ['"Instrument Sans"', "ui-sans-serif", "system-ui", "sans-serif"],
      },
      borderRadius: { sm: "8px", md: "12px", lg: "16px", pill: "999px" },
      maxWidth: { site: "1232px" },
    },
  },
};
