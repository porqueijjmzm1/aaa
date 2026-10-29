// Museum construction: room types, global upgrades, staff roles and prestige levels.

export const PRESTIGE_LEVELS = [
  { level: 1, name: 'Neighborhood Gallery', points: 0 },
  { level: 2, name: 'Local Attraction', points: 150 },
  { level: 3, name: 'Regional Museum', points: 750 },
  { level: 4, name: 'National Treasure', points: 2800 },
  { level: 5, name: 'International Landmark', points: 8500 },
  { level: 6, name: 'World-Famous Art Empire', points: 24000 },
];

// slots: whether the room has wall slots for paintings. cases: glass display cases.
export const ROOM_TYPES = {
  lobby: {
    id: 'lobby', name: 'Lobby & Reception', buildable: false, cost: 0, unlock: 1, slots: true, cases: 0,
    capacity: 10, appeal: 0, desc: 'Where every visit begins.',
  },
  gallery: {
    id: 'gallery', name: 'Gallery', buildable: true, cost: 1800, unlock: 1, slots: true, cases: 0,
    capacity: 10, appeal: 2, desc: 'A clean white room for your paintings.',
  },
  atrium: {
    id: 'atrium', name: 'Grand Staircase Atrium', buildable: true, cost: 30000, unlock: 3, slots: true, cases: 0,
    capacity: 10, appeal: 6, groundOnly: true, desc: 'Opens the upper floor. A sweeping staircase visitors love.',
  },
  luxury: {
    id: 'luxury', name: 'Luxury Gallery', buildable: true, cost: 22000, unlock: 3, slots: true, cases: 0,
    capacity: 8, appeal: 10, valueBoost: 0.08, desc: 'Marble, velvet and chandeliers. Paintings shown here feel more valuable.',
  },
  glass: {
    id: 'glass', name: 'Masterpiece Hall', buildable: true, cost: 35000, unlock: 3, slots: true, cases: 4,
    capacity: 10, appeal: 9, valueBoost: 0.05, security: 1, desc: 'Protective glass cases for your most precious works.',
  },
  vip: {
    id: 'vip', name: 'VIP Collectors Lounge', buildable: true, cost: 28000, unlock: 3, slots: true, cases: 0,
    capacity: 6, appeal: 4, vip: true, desc: 'Attracts collectors and investors, who negotiate more generously.',
  },
  shop: {
    id: 'shop', name: 'Gift Shop', buildable: true, cost: 4500, unlock: 1, slots: false, cases: 0,
    capacity: 8, appeal: 1, income: 'shop', desc: 'Postcards, prints and tote bags. Earns money from visitors.',
  },
  cafe: {
    id: 'cafe', name: 'Museum Café', buildable: true, cost: 7000, unlock: 2, slots: false, cases: 0,
    capacity: 10, appeal: 2, income: 'cafe', comfort: 8, desc: 'Coffee and cake. Visitors stay longer and spend more.',
  },
  event: {
    id: 'event', name: 'Event Hall', buildable: true, cost: 60000, unlock: 4, slots: true, cases: 0,
    capacity: 16, appeal: 5, events: true, desc: 'Host galas and exclusive evenings for the wealthy.',
  },
};

export const CELL_BASE_COST = 1600; // multiplied by growth for each cell already owned

// Each upgrade line has tiers; tier 0 is the starting state.
export const UPGRADES = {
  lighting: {
    id: 'lighting', name: 'Lighting', icon: 'light',
    tiers: [
      { name: 'Bare Bulbs', cost: 0, unlock: 1, appeal: 0, desc: 'Functional, flat light.' },
      { name: 'Track Lighting', cost: 1500, unlock: 1, appeal: 5, prestige: 10, desc: 'Adjustable tracks across every gallery.' },
      { name: 'Gallery Spotlights', cost: 9000, unlock: 2, appeal: 11, prestige: 25, desc: 'A pool of warm light on every painting.' },
      { name: 'Museum-Grade LED', cost: 45000, unlock: 3, appeal: 18, prestige: 60, desc: 'True colour rendering, zero UV damage.' },
      { name: 'Cinematic Smart Lighting', cost: 220000, unlock: 5, appeal: 26, prestige: 150, desc: 'Lighting that follows visitors through the rooms.' },
    ],
  },
  walls: {
    id: 'walls', name: 'Wall Finish', icon: 'wall',
    tiers: [
      { name: 'Bare Plaster', cost: 0, unlock: 1, appeal: 0, desc: 'Patchy and grey.' },
      { name: 'Gallery White', cost: 900, unlock: 1, appeal: 4, prestige: 8, desc: 'The classic white cube.' },
      { name: 'Feature Colours', cost: 7000, unlock: 2, appeal: 8, prestige: 20, desc: 'Deep museum tones behind the art.' },
      { name: 'Silk Damask Panels', cost: 38000, unlock: 3, appeal: 13, prestige: 50, desc: 'Woven silk, old-world elegance.' },
      { name: 'Carrara Marble', cost: 190000, unlock: 5, appeal: 19, prestige: 130, desc: 'Floor-to-ceiling Italian marble.' },
    ],
  },
  floors: {
    id: 'floors', name: 'Flooring', icon: 'floor',
    tiers: [
      { name: 'Polished Concrete', cost: 0, unlock: 1, appeal: 0, desc: 'Practical.' },
      { name: 'Oak Parquet', cost: 2500, unlock: 1, appeal: 4, prestige: 10, desc: 'Warm honey-coloured oak.' },
      { name: 'Herringbone Walnut', cost: 16000, unlock: 2, appeal: 8, prestige: 25, desc: 'Dark walnut laid in herringbone.' },
      { name: 'Travertine Stone', cost: 65000, unlock: 4, appeal: 12, prestige: 60, desc: 'Roman travertine with soft veining.' },
      { name: 'Checkered Marble', cost: 260000, unlock: 5, appeal: 17, prestige: 140, desc: 'Black-and-white marble, palace style.' },
    ],
  },
  security: {
    id: 'security', name: 'Security', icon: 'shield',
    tiers: [
      { name: 'Door Lock', cost: 0, unlock: 1, protect: 0, insure: 0, desc: 'A sturdy lock and good intentions.' },
      { name: 'Alarm System', cost: 2200, unlock: 1, protect: 0.3, insure: 0.5, prestige: 8, desc: 'Sirens and a monitored panel. Unlocks insurance.' },
      { name: 'CCTV Network', cost: 12000, unlock: 2, protect: 0.55, insure: 0.7, prestige: 20, desc: 'Cameras in every room.' },
      { name: 'Laser Grid', cost: 65000, unlock: 3, protect: 0.78, insure: 0.85, prestige: 50, desc: 'Invisible beams around every frame.' },
      { name: 'Biometric Vault', cost: 320000, unlock: 5, protect: 0.95, insure: 1.0, prestige: 120, desc: 'Nothing leaves without permission.' },
    ],
  },
  climate: {
    id: 'climate', name: 'Climate Control', icon: 'climate',
    tiers: [
      { name: 'Open Windows', cost: 0, unlock: 1, comfort: 0, run: 0, desc: 'Humidity does as it pleases.' },
      { name: 'Dehumidifiers', cost: 3000, unlock: 1, comfort: 4, run: 15, prestige: 8, desc: 'Fewer leaks and warped frames.' },
      { name: 'HVAC Climate Control', cost: 22000, unlock: 2, comfort: 8, run: 60, prestige: 25, desc: 'Steady 21°C and 50% humidity.' },
      { name: 'Conservation System', cost: 130000, unlock: 4, comfort: 12, run: 220, prestige: 80, desc: 'Lending-grade conditions; elite collectors trust you.' },
    ],
  },
  marketing: {
    id: 'marketing', name: 'Marketing', icon: 'megaphone',
    tiers: [
      { name: 'Word of Mouth', cost: 0, unlock: 1, traffic: 0, desc: 'Friends of friends.' },
      { name: 'Flyers & Posters', cost: 600, unlock: 1, traffic: 0.15, prestige: 4, desc: 'Every café in town has your poster.' },
      { name: 'City Billboard', cost: 5000, unlock: 2, traffic: 0.35, prestige: 12, desc: 'Your museum, ten metres tall.' },
      { name: 'Online Campaign', cost: 24000, unlock: 3, traffic: 0.6, prestige: 30, desc: 'Influencers and targeted ads.' },
      { name: 'Global Campaign', cost: 160000, unlock: 5, traffic: 1.0, prestige: 90, desc: 'Airports, magazines, prime-time TV.' },
    ],
  },
  studio: {
    id: 'studio', name: 'Art Studio', icon: 'easel',
    tiers: [
      { name: 'Garage Studio', cost: 0, unlock: 1, sessions: 3, quality: 0, desc: 'A single easel and a leaky skylight.' },
      { name: 'Bright Loft', cost: 1800, unlock: 1, sessions: 4, quality: 3, prestige: 8, desc: 'North light and room to step back.' },
      { name: 'Professional Atelier', cost: 14000, unlock: 2, sessions: 5, quality: 6, prestige: 20, desc: 'Proper easels, storage and ventilation.' },
      { name: 'Master Studio', cost: 95000, unlock: 3, sessions: 6, quality: 10, prestige: 55, desc: 'Assistants grind your pigments.' },
      { name: 'Legendary Atelier', cost: 520000, unlock: 5, sessions: 8, quality: 15, prestige: 140, desc: 'A converted chapel full of light.' },
    ],
  },
  facade: {
    id: 'facade', name: 'Architecture', icon: 'columns',
    tiers: [
      { name: 'Brick Storefront', cost: 0, unlock: 1, appeal: 0, desc: 'A converted shop on a quiet street.' },
      { name: 'Dressed Stone', cost: 6000, unlock: 2, appeal: 4, prestige: 15, desc: 'Pale limestone and a proper sign.' },
      { name: 'Neoclassical Portico', cost: 45000, unlock: 3, appeal: 9, prestige: 45, desc: 'Columns, pediment and grand steps.' },
      { name: 'Modern Glass Wing', cost: 210000, unlock: 4, appeal: 14, prestige: 110, desc: 'A striking glass and steel statement.' },
      { name: 'Grand Palace', cost: 1100000, unlock: 5, appeal: 22, prestige: 300, desc: 'Gilded domes. A destination in itself.' },
    ],
  },
  location: {
    id: 'location', name: 'Location', icon: 'pin',
    tiers: [
      { name: 'Small Town', cost: 0, unlock: 1, wealth: 1, traffic: 1, desc: 'Quiet streets, modest budgets.' },
      { name: 'City Centre', cost: 65000, unlock: 3, wealth: 2.4, traffic: 1.35, prestige: 60, desc: 'Tourists, office workers and the occasional collector.' },
      { name: 'Capital Arts District', cost: 650000, unlock: 4, wealth: 6, traffic: 1.7, prestige: 200, desc: 'Galleries, embassies and serious money.' },
      { name: 'Global Art Capital', cost: 5200000, unlock: 5, wealth: 16, traffic: 2.1, prestige: 600, desc: 'Where billionaires come to shop.' },
    ],
  },
};

export const UPGRADE_ORDER = ['studio', 'lighting', 'walls', 'floors', 'security', 'climate', 'marketing', 'facade', 'location'];

export const STAFF_ROLES = {
  receptionist: { id: 'receptionist', name: 'Receptionist', base: 70, unlock: 1, desc: 'Sells tickets faster, welcomes visitors (+satisfaction, +ticket income).', max: 2, uniform: '#6e1f2a' },
  guard: { id: 'guard', name: 'Security Guard', base: 90, unlock: 1, desc: 'Patrols rooms and stops thieves. Each guard covers about four rooms.', max: 8, uniform: '#1d2a44' },
  janitor: { id: 'janitor', name: 'Janitor', base: 55, unlock: 1, desc: 'Keeps the museum spotless. Each janitor covers about five rooms.', max: 6, uniform: '#5a6064' },
  curator: { id: 'curator', name: 'Curator', base: 160, unlock: 2, desc: 'Improves how art is shown (+appeal), attracts buyers, reveals buyer budgets and can auto-close deals.', max: 3, uniform: '#5a4632' },
  appraiser: { id: 'appraiser', name: 'Art Appraiser', base: 220, unlock: 2, desc: 'Sharper buyer-budget estimates, market forecasts and better auction results.', max: 2, uniform: '#2f3b33' },
  marketer: { id: 'marketer', name: 'Marketing Manager', base: 180, unlock: 2, desc: 'Brings in more visitors every day.', max: 3, uniform: '#38304a' },
};

export const LOCATION_SCENERY = [
  { ground: '#5d6b45', street: '#3c3c3c', skyline: 0, trees: 10 },
  { ground: '#4d5a3c', street: '#2f2f31', skyline: 1, trees: 7 },
  { ground: '#46523a', street: '#2a2a2c', skyline: 2, trees: 6 },
  { ground: '#3d4a36', street: '#252527', skyline: 3, trees: 6 },
];
