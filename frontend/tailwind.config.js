const { fontSize, spacing } = require("tailwindcss/defaultTheme");

// Only padding and gaps scale with the workspace density. Widths, heights,
// positioning, scroll geometry and touch-target minimums keep their values.
const densitySpacing = Object.fromEntries(Object.entries(spacing).filter(([, value]) => value.endsWith("rem")).map(([name, value]) => [name, `calc(${value} * var(--design-utility-density, 1))`]));

const cssColor = (value) => ({ opacityValue }) =>
    opacityValue === undefined
        ? value
        : `color-mix(in srgb, ${value} calc(${opacityValue} * 100%), transparent)`;

/** @type {import('tailwindcss').Config} */
module.exports = {
    darkMode: ["class"],
    content: [
        './pages/**/*.{ts,tsx}',
        './components/**/*.{ts,tsx}',
        './app/**/*.{ts,tsx}',
        './src/**/*.{ts,tsx}',
        './hooks/**/*.{ts,tsx}',
        './lib/**/*.{ts,tsx}',
    ],
    theme: {
        container: {
            center: true,
            padding: "2rem",
            screens: {
                "2xl": "1400px",
            },
        },
        extend: {
            colors: {
                border: "hsl(var(--border) / <alpha-value>)",
                input: "hsl(var(--input) / <alpha-value>)",
                ring: "hsl(var(--ring) / <alpha-value>)",
                background: "hsl(var(--background) / <alpha-value>)",
                foreground: "hsl(var(--foreground) / <alpha-value>)",
                primary: {
                    DEFAULT: cssColor("var(--color-primary, #C4704F)"),
                    hover: cssColor("var(--color-primary-hover, #A25A3D)"),
                    light: cssColor("var(--color-primary-light, #E5B299)"),
                    dark: cssColor("var(--color-primary-dark, #A25A3D)"),
                    foreground: "hsl(var(--primary-foreground) / <alpha-value>)",
                },
                secondary: {
                    DEFAULT: "hsl(var(--secondary) / <alpha-value>)",
                    foreground: "hsl(var(--secondary-foreground) / <alpha-value>)",
                },
                destructive: {
                    DEFAULT: "hsl(var(--destructive) / <alpha-value>)",
                    foreground: "hsl(var(--destructive-foreground) / <alpha-value>)",
                },
                muted: {
                    DEFAULT: "hsl(var(--muted) / <alpha-value>)",
                    foreground: "hsl(var(--muted-foreground) / <alpha-value>)",
                },
                accent: {
                    DEFAULT: "hsl(var(--accent) / <alpha-value>)",
                    foreground: "hsl(var(--accent-foreground) / <alpha-value>)",
                },
                popover: {
                    DEFAULT: "hsl(var(--popover) / <alpha-value>)",
                    foreground: "hsl(var(--popover-foreground) / <alpha-value>)",
                },
                card: {
                    DEFAULT: "hsl(var(--card) / <alpha-value>)",
                    foreground: "hsl(var(--card-foreground) / <alpha-value>)",
                },
                "primary-text": "hsl(var(--design-primary-text, var(--primary)) / <alpha-value>)",
                highlight: "hsl(var(--design-accent, var(--primary)) / <alpha-value>)",
                success: {
                    DEFAULT: "hsl(var(--success) / <alpha-value>)",
                    foreground: "hsl(var(--success-foreground) / <alpha-value>)",
                    soft: "hsl(var(--design-success-soft, var(--muted)) / <alpha-value>)",
                },
                warning: {
                    DEFAULT: "hsl(var(--warning) / <alpha-value>)",
                    foreground: "hsl(var(--warning-foreground) / <alpha-value>)",
                    soft: "hsl(var(--design-warning-soft, var(--muted)) / <alpha-value>)",
                },
                error: {
                    DEFAULT: "hsl(var(--destructive) / <alpha-value>)",
                    foreground: "hsl(var(--destructive-foreground) / <alpha-value>)",
                    soft: "hsl(var(--design-error-soft, var(--muted)) / <alpha-value>)",
                },
                information: {
                    DEFAULT: "hsl(var(--information, var(--primary)) / <alpha-value>)",
                    foreground: "hsl(var(--information-foreground, var(--primary-foreground)) / <alpha-value>)",
                    soft: "hsl(var(--design-information-soft, var(--muted)) / <alpha-value>)",
                },
                category: Object.fromEntries(["violet", "teal", "rose", "pink", "cyan"].map(name => [
                    name, {
                        DEFAULT: `hsl(var(--design-category-${name}, var(--information)) / <alpha-value>)`,
                        soft: `hsl(var(--design-category-${name}-soft, var(--muted)) / <alpha-value>)`,
                    },
                ])),
                media: {
                    stage: cssColor("var(--design-media-stage, #171717)"),
                    "stage-text": cssColor("var(--design-media-stage-text, #ffffff)"),
                    panel: cssColor("var(--design-media-panel, #1e293b)"),
                    text: cssColor("var(--design-media-text, #f8fafc)"),
                    control: cssColor("var(--design-media-control, #334155)"),
                    "control-text": cssColor("var(--design-media-control-text, #ffffff)"),
                    hover: cssColor("var(--design-media-hover, #475569)"),
                    border: cssColor("var(--design-media-border, #94a3b8)"),
                    error: cssColor("var(--design-media-error, #fca5a5)"),
                    success: cssColor("var(--design-media-success, #86efac)"),
                },
                earth: {
                    primary: '#6366F1', // Vibrant Indigo
                    dark: '#4F46E5',    // Deep Indigo
                    light: '#A5B4FC',   // Soft Indigo
                    lighter: '#EEF2FF', // Very Light Indigo
                },
                olive: {
                    primary: '#8B5CF6', // Purple
                    dark: '#7C3AED',    // Deep Purple
                    light: '#C4B5FD',   // Soft Purple
                },
                neutral: {
                    light: '#F8FAFC',   // Very Light Slate
                    medium: '#E2E8F0',  // Light Slate
                    dark: '#475569',    // Slate Gray
                }
            },
            fontSize: {
                ...Object.fromEntries(
                    Object.entries(fontSize).map(([name, [size, lineHeight]]) => [
                        name,
                        [
                            `calc(${size} * var(--design-utility-type-scale, 1))`,
                            { ...lineHeight, lineHeight: lineHeight.lineHeight === "1" ? "1" : `calc(${lineHeight.lineHeight} * var(--design-utility-type-scale, 1))` },
                        ],
                    ]),
                ),
                ...Object.fromEntries(Array.from({ length: 16 }, (_, index) => {
                    const size = index + 8;
                    return [`design-${size}`, [`calc(${size}px * var(--design-utility-type-scale, 1))`, { lineHeight: "1.4" }]];
                })),
            },
            spacing: Object.fromEntries([1, 2, 3, 4, 5, 6, 8, 10, 12, 16].map(size =>
                [`design-${size}`, `calc(${size / 4}rem * var(--design-density, 1))`]
            )),
            padding: densitySpacing,
            gap: densitySpacing,
            space: densitySpacing,
            boxShadow: {
                design: "var(--design-shadow, 0 1px 3px rgb(0 0 0 / 0.09))",
                "design-raised": "var(--design-shadow-raised, 0 8px 20px rgb(0 0 0 / 0.09))",
                "design-inset": "var(--design-shadow-inset, inset 0 1px 3px rgb(0 0 0 / 0.09))",
            },
            borderRadius: {
                DEFAULT: "calc(var(--design-control-radius, 0.75rem) / 3)",
                "design-control": "var(--design-control-radius, 0.75rem)",
                "design-group": "var(--design-group-radius, 1rem)",
                "design-panel": "var(--design-panel-radius, 1.5rem)",
                lg: "var(--radius)",
                md: "calc(var(--radius) - 2px)",
                sm: "calc(var(--radius) - 4px)",
            },
        },
    },
    plugins: [require("tailwindcss-animate")],
}
