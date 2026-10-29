// Art creation options. "unlock" is the museum prestige level required.
// q / o / e are modifiers to quality, originality and emotional impact.

export const STYLES = {
  abstract: {
    id: 'abstract', name: 'Abstract', unlock: 1, q: 0, o: 8, e: 2,
    desc: 'Pure form, colour and gesture, freed from representation.',
    techniques: ['drip', 'impasto', 'collage'], brushes: ['flat', 'knife'], frames: ['black', 'float', 'none'],
  },
  realism: {
    id: 'realism', name: 'Realism', unlock: 1, q: 4, o: -6, e: 0,
    desc: 'Faithful light, form and detail.',
    techniques: ['glazing', 'sfumato'], brushes: ['fine', 'round'], frames: ['gold', 'simple', 'float'],
  },
  impressionism: {
    id: 'impressionism', name: 'Impressionism', unlock: 1, q: 1, o: 2, e: 6,
    desc: 'Broken colour and fleeting light, captured in quick strokes.',
    techniques: ['alla_prima', 'pointillism', 'impasto'], brushes: ['round', 'flat', 'fan'], frames: ['gold', 'simple'],
  },
  expressionism: {
    id: 'expressionism', name: 'Expressionism', unlock: 2, q: 0, o: 4, e: 12,
    desc: 'Raw feeling over accuracy. Distorted, bold and turbulent.',
    techniques: ['impasto', 'alla_prima'], brushes: ['knife', 'flat'], frames: ['black', 'simple'],
  },
  surrealism: {
    id: 'surrealism', name: 'Surrealism', unlock: 3, q: 2, o: 10, e: 6,
    desc: 'Dream logic rendered with uncanny precision.',
    techniques: ['glazing', 'sfumato'], brushes: ['fine', 'airbrush'], frames: ['float', 'gold', 'black'],
  },
  classical: {
    id: 'classical', name: 'Classical', unlock: 4, q: 6, o: -8, e: 4,
    desc: 'Old-master chiaroscuro, warm glazes and noble subjects.',
    techniques: ['glazing', 'sfumato'], brushes: ['fine', 'round'], frames: ['baroque', 'gold'],
  },
  modern: {
    id: 'modern', name: 'Modern', unlock: 4, q: 1, o: 6, e: -2,
    desc: 'Hard edges, colour fields and pop sensibility.',
    techniques: ['collage', 'alla_prima'], brushes: ['flat', 'airbrush'], frames: ['black', 'float'],
  },
  experimental: {
    id: 'experimental', name: 'Experimental', unlock: 5, q: -4, o: 16, e: 0,
    desc: 'Generative systems, glitches and unheard-of processes.',
    techniques: ['drip', 'collage', 'pointillism'], brushes: ['airbrush', 'knife', 'sponge'], frames: ['float', 'none', 'black'],
  },
};

export const THEMES = {
  landscape: { id: 'landscape', name: 'Landscape', unlock: 1, e: 2, orient: 'land', palettes: ['sunset', 'meadow', 'autumn', 'ocean'], bad: ['neon'] },
  portrait: { id: 'portrait', name: 'Portrait', unlock: 1, e: 8, orient: 'port', palettes: ['earth', 'royal', 'crimson', 'pastel'], bad: ['neon', 'mono'] },
  stilllife: { id: 'stilllife', name: 'Still Life', unlock: 1, e: -2, orient: 'land', palettes: ['earth', 'autumn', 'royal', 'verdigris'], bad: ['neon'] },
  nature: { id: 'nature', name: 'Nature', unlock: 1, e: 4, orient: 'land', palettes: ['meadow', 'pastel', 'autumn', 'verdigris'], bad: ['mono'] },
  seascape: { id: 'seascape', name: 'Seascape', unlock: 2, e: 5, orient: 'land', palettes: ['ocean', 'nocturne', 'sunset', 'verdigris'], bad: ['crimson'] },
  architecture: { id: 'architecture', name: 'Architecture', unlock: 2, e: -2, orient: 'port', palettes: ['earth', 'mono', 'royal', 'autumn'], bad: ['pastel'] },
  cityscape: { id: 'cityscape', name: 'Cityscape', unlock: 3, e: 3, orient: 'land', palettes: ['nocturne', 'neon', 'mono', 'sunset'], bad: ['meadow'] },
  mythology: { id: 'mythology', name: 'Mythology', unlock: 3, e: 10, orient: 'port', palettes: ['royal', 'crimson', 'sunset', 'earth'], bad: ['pastel'] },
  cosmic: { id: 'cosmic', name: 'Cosmic', unlock: 4, e: 8, orient: 'land', palettes: ['nocturne', 'neon', 'royal', 'crimson'], bad: ['earth', 'meadow'] },
};

// Six colours each: darkest -> lightest, with accents in the middle.
export const PALETTES = {
  sunset: { id: 'sunset', name: 'Sunset Ember', unlock: 1, cost: 0, mood: 'warm', colors: ['#2b1d3a', '#6b2f4f', '#d9534f', '#f39c4a', '#f7d488', '#fff3d6'] },
  ocean: { id: 'ocean', name: 'Ocean Mist', unlock: 1, cost: 0, mood: 'cool', colors: ['#0b1d33', '#1f4e79', '#3a8fb7', '#7fc8d9', '#d9f0f2', '#f4e9d8'] },
  meadow: { id: 'meadow', name: 'Spring Meadow', unlock: 1, cost: 0, mood: 'calm', colors: ['#1e3b1a', '#3f6e2a', '#86b347', '#d8e27a', '#f6d55c', '#fdf6e3'] },
  earth: { id: 'earth', name: 'Earth & Umber', unlock: 1, cost: 0, mood: 'calm', colors: ['#1c1510', '#4a3626', '#8a6a4b', '#b89b72', '#d9c8a5', '#efe6d2'] },
  autumn: { id: 'autumn', name: 'Autumn Ochre', unlock: 1, cost: 5, mood: 'warm', colors: ['#2a1708', '#6b3a12', '#b5651d', '#e0a33a', '#f2d27a', '#f7ead0'] },
  pastel: { id: 'pastel', name: 'Pastel Dream', unlock: 1, cost: 5, mood: 'calm', colors: ['#5b6c8f', '#a3b5d9', '#f2b5c4', '#f7d9a8', '#c8e6c9', '#fdfbf7'] },
  mono: { id: 'mono', name: 'Monochrome Ink', unlock: 2, cost: 0, mood: 'stark', colors: ['#0a0a0a', '#333333', '#666666', '#999999', '#cccccc', '#f5f5f0'] },
  crimson: { id: 'crimson', name: 'Crimson Passion', unlock: 2, cost: 15, mood: 'intense', colors: ['#1a0507', '#5c0d14', '#a3161f', '#d94b3b', '#f0a07a', '#f7e1cf'] },
  nocturne: { id: 'nocturne', name: 'Nocturne Blue', unlock: 2, cost: 15, mood: 'cool', colors: ['#05070f', '#0f1a3a', '#23407a', '#4f7cc0', '#a9c6ef', '#f3e9b0'] },
  verdigris: { id: 'verdigris', name: 'Verdigris Jade', unlock: 3, cost: 25, mood: 'calm', colors: ['#06231f', '#0f4c45', '#2a8c7d', '#7cc6b0', '#e8c27a', '#f6efe0'] },
  royal: { id: 'royal', name: 'Royal Gold', unlock: 3, cost: 60, mood: 'intense', colors: ['#0e0f2a', '#2c2a6b', '#7a2d8c', '#c9a43b', '#f1d27a', '#fbf3dc'] },
  neon: { id: 'neon', name: 'Neon Pop', unlock: 4, cost: 40, mood: 'intense', colors: ['#120024', '#3d0a6b', '#ff2e88', '#18e0ff', '#ffe94d', '#f9f9ff'] },
};

export const BRUSHES = {
  round: { id: 'round', name: 'Round Bristle', unlock: 1, cost: 8, q: 2, o: 0, e: 2, dab: 1.0, desc: 'Versatile all-rounder.' },
  flat: { id: 'flat', name: 'Flat Bristle', unlock: 1, cost: 8, q: 1, o: 1, e: 2, dab: 1.25, desc: 'Bold, blocky strokes.' },
  fine: { id: 'fine', name: 'Fine Sable', unlock: 1, cost: 18, q: 6, o: 0, e: -1, dab: 0.6, desc: 'Precise detail, smooth finish.' },
  knife: { id: 'knife', name: 'Palette Knife', unlock: 2, cost: 14, q: -1, o: 4, e: 5, dab: 1.7, desc: 'Thick sculpted paint.' },
  fan: { id: 'fan', name: 'Fan Brush', unlock: 2, cost: 12, q: 2, o: 2, e: 2, dab: 1.1, desc: 'Foliage, skies and soft textures.' },
  airbrush: { id: 'airbrush', name: 'Airbrush', unlock: 3, cost: 70, q: 4, o: 3, e: -2, dab: 0.9, desc: 'Flawless gradients.' },
  sponge: { id: 'sponge', name: 'Sea Sponge', unlock: 4, cost: 6, q: -3, o: 6, e: 2, dab: 1.4, desc: 'Unpredictable organic marks.' },
};

export const TECHNIQUES = {
  alla_prima: { id: 'alla_prima', name: 'Alla Prima', unlock: 1, cost: 0, q: 0, o: 1, e: 3, desc: 'Wet-on-wet, painted in a single session.' },
  glazing: { id: 'glazing', name: 'Glazing', unlock: 1, cost: 25, q: 5, o: -1, e: 2, desc: 'Luminous transparent layers.' },
  impasto: { id: 'impasto', name: 'Impasto', unlock: 1, cost: 20, q: 1, o: 3, e: 5, desc: 'Thick, textured paint that catches light.' },
  pointillism: { id: 'pointillism', name: 'Pointillism', unlock: 2, cost: 10, q: 2, o: 5, e: 0, desc: 'Countless dots of pure colour.' },
  drip: { id: 'drip', name: 'Drip Painting', unlock: 2, cost: 15, q: -2, o: 8, e: 4, desc: 'Poured and flung paint.' },
  sfumato: { id: 'sfumato', name: 'Sfumato', unlock: 3, cost: 30, q: 4, o: 0, e: 3, desc: 'Smoky, edgeless transitions.' },
  collage: { id: 'collage', name: 'Collage', unlock: 4, cost: 35, q: 0, o: 9, e: 0, desc: 'Torn papers and found materials.' },
};

// w/h are metres in the 3D museum (landscape orientation).
export const SIZES = {
  small: { id: 'small', name: 'Small', dims: '40×30 cm', unlock: 1, cost: 20, area: 0.5, value: 0.8, q: 2, e: -4, w: 0.8, h: 0.6 },
  medium: { id: 'medium', name: 'Medium', dims: '70×50 cm', unlock: 1, cost: 55, area: 1, value: 1.0, q: 0, e: 0, w: 1.2, h: 0.9 },
  large: { id: 'large', name: 'Large', dims: '120×90 cm', unlock: 2, cost: 160, area: 2.2, value: 1.45, q: -1, e: 4, w: 1.75, h: 1.3 },
  monumental: { id: 'monumental', name: 'Monumental', dims: '200×150 cm', unlock: 4, cost: 520, area: 4.5, value: 2.1, q: -3, e: 9, w: 2.4, h: 1.8 },
};

export const MATERIALS = {
  cotton: { id: 'cotton', name: 'Cotton Duck', unlock: 1, cost: 10, q: 0, rarity: 0, desc: 'Affordable and forgiving.' },
  linen: { id: 'linen', name: 'Fine Linen', unlock: 2, cost: 45, q: 4, rarity: 4, desc: 'Tight weave, longer life.' },
  belgian: { id: 'belgian', name: 'Belgian Linen', unlock: 3, cost: 140, q: 8, rarity: 9, desc: 'Museum-grade, coveted by collectors.' },
};

export const FRAMES = {
  none: { id: 'none', name: 'Gallery Wrap', unlock: 1, cost: 0, value: 0.97, color: '#1b1b1b', metal: 0, rough: 0.8, width: 0.0, ornate: 0 },
  simple: { id: 'simple', name: 'Natural Oak', unlock: 1, cost: 25, value: 1.0, color: '#9a6b3f', metal: 0, rough: 0.6, width: 0.06, ornate: 0 },
  black: { id: 'black', name: 'Matte Black', unlock: 1, cost: 35, value: 1.02, color: '#151515', metal: 0.1, rough: 0.55, width: 0.05, ornate: 0 },
  float: { id: 'float', name: 'Silver Float', unlock: 2, cost: 90, value: 1.04, color: '#c9cdd2', metal: 0.9, rough: 0.3, width: 0.035, ornate: 0 },
  gold: { id: 'gold', name: 'Gilded Gold', unlock: 2, cost: 180, value: 1.06, color: '#c99a3c', metal: 1.0, rough: 0.32, width: 0.09, ornate: 1 },
  baroque: { id: 'baroque', name: 'Baroque Gilt', unlock: 3, cost: 600, value: 1.1, color: '#b8862b', metal: 1.0, rough: 0.38, width: 0.15, ornate: 2 },
};

export const RARITY = {
  common: { id: 'common', name: 'Common', mult: 1.0, color: '#b9b2a6', order: 0 },
  uncommon: { id: 'uncommon', name: 'Uncommon', mult: 1.2, color: '#7fbf8f', order: 1 },
  rare: { id: 'rare', name: 'Rare', mult: 1.6, color: '#6fa8dc', order: 2 },
  epic: { id: 'epic', name: 'Epic', mult: 2.4, color: '#b48ce0', order: 3 },
  legendary: { id: 'legendary', name: 'Legendary', mult: 4.0, color: '#e8c25a', order: 4 },
};

export const RATING_BANDS = [
  { min: 1, max: 3, label: 'Amateur artwork' },
  { min: 4, max: 5, label: 'Average artwork' },
  { min: 6, max: 7, label: 'Impressive work' },
  { min: 8, max: 9, label: 'Masterpiece' },
  { min: 10, max: 10, label: 'Legendary masterpiece' },
];
export const ratingLabel = r => (RATING_BANDS.find(b => r >= b.min && r <= b.max) || RATING_BANDS[0]).label;

// Value multiplier from a critic rating (1..10).
export const RATING_MULT = [0, 0.35, 0.45, 0.6, 0.78, 1.0, 1.25, 1.6, 2.2, 3.2, 5.5];
