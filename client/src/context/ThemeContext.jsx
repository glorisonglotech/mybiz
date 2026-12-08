import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import api from '@/lib/api';

const ThemeContext = createContext();

export const useAppTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useAppTheme must be used within a ThemeProvider');
  }
  return context;
};

/**
 * The one and only MyBiz theme: white background, black text, green accents.
 * There is no dark mode and no theme switching.
 *
 * Values for the CSS variables are HSL triplets ("h s% l%") so they work with
 * Tailwind / shadcn tokens such as `bg-primary` and `text-foreground`.
 * Green is #16a34a (green-600): bright and clearly green, while white text on
 * it stays readable at button and heading sizes.
 * Rule for every pair below: a dark or strongly coloured background always
 * gets white text, a light background always gets near-black text.
 */
export const APP_THEME = {
  name: 'MyBiz',
  description: 'White background, black text, green accents',
  hex: {
    primary: '#0be95cff',
    primaryDark: '#04e055ff',
    background: '#ffffff',
    foreground: '#0c0a09',
  },
  hsl: {
    background: '0 0% 100%',
    foreground: '20 14% 4%',
    card: '0 0% 100%',
    cardForeground: '20 14% 4%',
    popover: '0 0% 100%',
    popoverForeground: '20 14% 4%',
    primary: '142 76% 36%',
    primaryForeground: '0 0% 100%',
    secondary: '60 5% 96%',
    secondaryForeground: '20 14% 4%',
    muted: '60 5% 96%',
    mutedForeground: '33 5% 32%',
    accent: '138 76% 97%',
    accentForeground: '142 72% 29%',
    border: '20 6% 90%',
    input: '20 6% 90%',
    ring: '142 76% 36%',
    // Strongly coloured or dark surfaces: always white text
    destructive: '0 72% 51%',
    destructiveForeground: '0 0% 100%',
    surfaceDark: '20 14% 4%',
    surfaceDarkForeground: '0 0% 100%',
  },
};

// Kept so older settings screens that read these values keep working.
// There is only one entry, so there is nothing to choose between.
export const AVAILABLE_THEMES = {
  light: {
    name: APP_THEME.name,
    description: APP_THEME.description,
    preview: 'bg-white text-stone-950 border border-green-600',
    category: 'default',
    colors: {
      primary: APP_THEME.hex.primary,
      secondary: APP_THEME.hex.primaryDark,
      accent: APP_THEME.hex.primary,
      background: APP_THEME.hex.background,
      foreground: APP_THEME.hex.foreground,
    },
  },
};

const FONT_SIZES = {
  small: { name: 'Small', class: 'text-sm', value: '14px' },
  medium: { name: 'Medium', class: 'text-base', value: '16px' },
  large: { name: 'Large', class: 'text-lg', value: '18px' },
  xlarge: { name: 'Extra Large', class: 'text-xl', value: '20px' },
};

const BORDER_RADIUS = {
  none: { name: 'None', value: '0px' },
  small: { name: 'Small', value: '4px' },
  medium: { name: 'Medium', value: '8px' },
  large: { name: 'Large', value: '12px' },
  xlarge: { name: 'Extra Large', value: '16px' },
};

const STORAGE_KEY = 'app-theme-settings';

const DEFAULT_PREFS = {
  sidebarCollapsed: false,
  compactMode: false,
  highContrast: false,
  reducedMotion: false,
  animations: true,
  fontSize: 'medium',
  borderRadius: 'medium',
  soundEnabled: true,
  autoSave: true,
};

// Keep only known keys with valid values. This also drops anything old saved
// by the previous multi-theme version (theme name, custom accent colour).
const sanitize = (raw) => {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;

  ['sidebarCollapsed', 'compactMode', 'highContrast', 'reducedMotion',
    'animations', 'soundEnabled', 'autoSave'].forEach((key) => {
    if (typeof raw[key] === 'boolean') out[key] = raw[key];
  });
  if (FONT_SIZES[raw.fontSize]) out.fontSize = raw.fontSize;
  if (BORDER_RADIUS[raw.borderRadius]) out.borderRadius = raw.borderRadius;
  return out;
};

const loadSavedPrefs = () => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return { ...DEFAULT_PREFS, ...sanitize(saved ? JSON.parse(saved) : null) };
  } catch (error) {
    console.error('Error loading appearance settings:', error);
    return DEFAULT_PREFS;
  }
};

export const ThemeProvider = ({ children }) => {
  // Read saved settings during the first render so there is no flash.
  const [prefs, setPrefs] = useState(loadSavedPrefs);
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);

  const {
    sidebarCollapsed, compactMode, highContrast, reducedMotion,
    animations, fontSize, borderRadius, soundEnabled, autoSave,
  } = prefs;

  // Stable setters, each accepting a value or an updater function.
  const setters = useMemo(() => {
    const make = (key) => (value) =>
      setPrefs((prev) => ({
        ...prev,
        [key]: typeof value === 'function' ? value(prev[key]) : value,
      }));
    return {
      setSidebarCollapsed: make('sidebarCollapsed'),
      setCompactMode: make('compactMode'),
      setHighContrast: make('highContrast'),
      setReducedMotion: make('reducedMotion'),
      setAnimations: make('animations'),
      setFontSize: make('fontSize'),
      setBorderRadius: make('borderRadius'),
      setSoundEnabled: make('soundEnabled'),
      setAutoSave: make('autoSave'),
    };
  }, []);

  // Follow the operating system's reduced-motion setting as well.
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setSystemReducedMotion(query.matches);
    const onChange = (e) => setSystemReducedMotion(e.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const motionOff = reducedMotion || systemReducedMotion || !animations;

  // Apply the theme. This always runs the same light palette.
  useEffect(() => {
    const root = document.documentElement;

    root.setAttribute('data-theme', 'light');
    root.classList.remove('dark');
    root.style.colorScheme = 'light';

    Object.entries(APP_THEME.hsl).forEach(([name, value]) => {
      const cssName = name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      root.style.setProperty(`--${cssName}`, value);
    });

    // Plain colour variables, in case other styles use them
    root.style.setProperty('--color-primary', APP_THEME.hex.primary);
    root.style.setProperty('--color-accent', APP_THEME.hex.primary);
    root.style.setProperty('--color-background', APP_THEME.hex.background);
    root.style.setProperty('--color-foreground', APP_THEME.hex.foreground);

    document.body.style.backgroundColor = APP_THEME.hex.background;
    document.body.style.color = APP_THEME.hex.foreground;
  }, []);

  // Apply the personal preferences.
  useEffect(() => {
    const root = document.documentElement;

    root.style.setProperty('--font-size-base', FONT_SIZES[fontSize].value);
    root.style.setProperty('--radius', BORDER_RADIUS[borderRadius].value);
    root.style.setProperty('--border-radius-base', BORDER_RADIUS[borderRadius].value);
    root.style.setProperty('--spacing-scale', compactMode ? '0.75' : '1');
    root.style.setProperty('--animation-duration', motionOff ? '0s' : '0.3s');
    root.style.setProperty('--transition-duration', motionOff ? '0s' : '0.2s');

    root.classList.toggle('high-contrast', highContrast);
    root.classList.toggle('reduce-motion', reducedMotion || systemReducedMotion);
    root.classList.toggle('no-animations', !animations);
  }, [fontSize, borderRadius, compactMode, highContrast, reducedMotion,
    systemReducedMotion, animations, motionOff]);

  // Load the user's saved preferences from the server.
  useEffect(() => {
    let cancelled = false;

    const loadFromServer = async () => {
      try {
        const token = localStorage.getItem('token');
        if (token) {
          const response = await api.get('/user/profile', {
            headers: { Authorization: `Bearer ${token}` },
          });
          const serverPrefs = sanitize(response.data.themePreferences);
          if (!cancelled && Object.keys(serverPrefs).length > 0) {
            setPrefs((prev) => ({ ...prev, ...serverPrefs }));
          }
        }
      } catch (error) {
        console.log('Could not load appearance settings from server:', error.message);
      } finally {
        if (!cancelled) setIsInitialized(true);
      }
    };

    loadFromServer();
    return () => {
      cancelled = true;
    };
  }, []);

  // Save locally on every change.
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch (error) {
      console.error('Error saving appearance settings:', error);
    }
  }, [prefs]);

  // Sync to the server (debounced) once the server copy has been loaded.
  useEffect(() => {
    if (!isInitialized) return undefined;

    const timer = setTimeout(async () => {
      try {
        const token = localStorage.getItem('token');
        if (token) {
          await api.put(
            '/user/settings',
            {
              section: 'appearance',
              // `theme` is always "light": there is only one theme now.
              settings: { theme: 'light', ...prefs },
            },
            { headers: { Authorization: `Bearer ${token}` } }
          );
        }
      } catch (error) {
        console.log('Could not sync appearance settings:', error.message);
      }
    }, 1000);

    return () => clearTimeout(timer);
  }, [isInitialized, prefs]);

  const value = useMemo(
    () => ({
      // Theme. Fixed, kept so existing screens don't break.
      theme: 'light',
      setTheme: () => {},
      themes: Object.keys(AVAILABLE_THEMES),
      availableThemes: AVAILABLE_THEMES,

      // Layout
      sidebarCollapsed,
      setSidebarCollapsed: setters.setSidebarCollapsed,
      compactMode,
      setCompactMode: setters.setCompactMode,

      // Accessibility
      animations,
      setAnimations: setters.setAnimations,
      reducedMotion,
      setReducedMotion: setters.setReducedMotion,
      highContrast,
      setHighContrast: setters.setHighContrast,

      // Typography
      fontSize,
      setFontSize: setters.setFontSize,
      fontSizes: FONT_SIZES,

      // Shape and colour (accent is fixed to the brand green)
      borderRadius,
      setBorderRadius: setters.setBorderRadius,
      borderRadiusOptions: BORDER_RADIUS,
      customAccentColor: APP_THEME.hex.primary,
      setCustomAccentColor: () => {},

      // App preferences
      soundEnabled,
      setSoundEnabled: setters.setSoundEnabled,
      autoSave,
      setAutoSave: setters.setAutoSave,
    }),
    [sidebarCollapsed, compactMode, animations, reducedMotion, highContrast,
      fontSize, borderRadius, soundEnabled, autoSave, setters]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};