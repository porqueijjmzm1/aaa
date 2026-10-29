// Achievements, guided goals and daily challenge templates.
// Checks receive the full game state.

const sold = s => s.stats.sales;
const cells = s => Object.keys(s.museum.cells).length;
const staffCount = s => s.staff.length;
const maxRating = s => { for (let r = 10; r >= 1; r--) if ((s.stats.ratings[r] || 0) > 0) return r; return 0; };

export const ACHIEVEMENTS = [
  { id: 'first_stroke', name: 'First Stroke', desc: 'Create your first painting.', check: s => s.stats.created >= 1 },
  { id: 'prolific', name: 'Prolific', desc: 'Create 25 paintings.', check: s => s.stats.created >= 25 },
  { id: 'workaholic', name: 'Workaholic', desc: 'Create 100 paintings.', check: s => s.stats.created >= 100 },
  { id: 'first_sale', name: 'Open for Business', desc: 'Sell your first painting.', check: s => sold(s) >= 1 },
  { id: 'dealer', name: 'Art Dealer', desc: 'Sell 25 paintings.', check: s => sold(s) >= 25 },
  { id: 'magnate', name: 'Magnate', desc: 'Sell 150 paintings.', check: s => sold(s) >= 150 },
  { id: 'k10', name: 'Five Figures', desc: 'Sell a painting for €10,000 or more.', check: s => s.stats.highestSale >= 10000 },
  { id: 'k100', name: 'Six Figures', desc: 'Sell a painting for €100,000 or more.', check: s => s.stats.highestSale >= 100000 },
  { id: 'm1', name: 'The Million Club', desc: 'Sell a painting for €1,000,000 or more.', check: s => s.stats.highestSale >= 1000000 },
  { id: 'rated7', name: 'Impressive', desc: 'Receive a 7/10 or better.', check: s => maxRating(s) >= 7 },
  { id: 'rated8', name: 'Masterpiece', desc: 'Receive an 8/10 or better.', check: s => maxRating(s) >= 8 },
  { id: 'rated9', name: 'Old Master', desc: 'Receive a 9/10.', check: s => maxRating(s) >= 9 },
  { id: 'rated10', name: 'Legend', desc: 'Receive a perfect 10/10.', check: s => maxRating(s) >= 10 },
  { id: 'yuki9', name: 'Ice Queen Melted', desc: 'Get a 9+ from Yuki Tanabe.', check: s => (s.stats.yukiBest || 0) >= 9 },
  { id: 'hard_bargain', name: 'Hard Bargain', desc: 'Sell at 125% or more of the estimated value.', check: s => (s.stats.bestRatio || 0) >= 1.25 },
  { id: 'patience', name: 'Not For Sale', desc: 'Refuse to sell a painting to a wealthy buyer.', check: s => (s.stats.refusals || 0) >= 1 },
  { id: 'expansion', name: 'Expansion', desc: 'Own 4 rooms.', check: s => cells(s) >= 4 },
  { id: 'big_museum', name: 'Big Museum', desc: 'Own 10 rooms.', check: s => cells(s) >= 10 },
  { id: 'upstairs', name: 'Going Up', desc: 'Build a room on the upper floor.', check: s => Object.keys(s.museum.cells).some(k => k.startsWith('1:')) },
  { id: 'team', name: 'Team Player', desc: 'Employ 5 staff.', check: s => staffCount(s) >= 5 },
  { id: 'crowd', name: 'Crowd Pleaser', desc: 'Welcome 60 visitors in one day.', check: s => (s.stats.bestDayVisitors || 0) >= 60 },
  { id: 'five_star', name: 'Five Stars', desc: 'Reach a 4.5★ museum rating.', check: s => s.rating >= 4.5 && s.reviews.length >= 10 },
  { id: 'auction_sale', name: 'Going Once…', desc: 'Sell a painting at auction.', check: s => (s.stats.auctionSales || 0) >= 1 },
  { id: 'auction_win', name: 'Sold to the Museum', desc: 'Win a famous artwork at auction.', check: s => (s.stats.auctionWins || 0) >= 1 },
  { id: 'vip', name: 'Velvet Rope', desc: 'Sell to a celebrity or billionaire.', check: s => (s.stats.vipSales || 0) >= 1 },
  { id: 'legendary', name: 'Divine Spark', desc: 'Paint a Legendary-rarity work.', check: s => (s.stats.legendaryPainted || 0) >= 1 },
  { id: 'rich', name: 'Millionaire', desc: 'Hold €1,000,000 in cash.', check: s => s.money >= 1000000 },
  { id: 'lvl3', name: 'Regional Pride', desc: 'Reach Regional Museum status.', check: s => s.prestige.level >= 3 },
  { id: 'lvl5', name: 'On the Map', desc: 'Reach International Landmark status.', check: s => s.prestige.level >= 5 },
  { id: 'empire', name: 'Art Empire', desc: 'Become a World-Famous Art Empire.', check: s => s.prestige.level >= 6 },
];

export const GOALS = [
  { id: 'g_paint', text: 'Paint your first artwork in the Studio', reward: 150, check: s => s.stats.created >= 1 },
  { id: 'g_critic', text: 'Get a painting evaluated by a critic', reward: 150, check: s => s.stats.reviews >= 1 },
  { id: 'g_hang', text: 'Hang a painting on a museum wall', reward: 150, check: s => s.stats.hung >= 1 },
  { id: 'g_sell', text: 'Sell a painting to a visitor', reward: 300, check: s => s.stats.sales >= 1 },
  { id: 'g_room', text: 'Build a new room (Build menu)', reward: 400, check: s => Object.keys(s.museum.cells).length >= 3 },
  { id: 'g_upgrade', text: 'Buy any museum upgrade', reward: 400, check: s => Object.values(s.museum.upgrades).some(v => v > 0) },
  { id: 'g_staff', text: 'Hire your first staff member', reward: 400, check: s => s.staff.length >= 1 },
  { id: 'g_sales2k', text: 'Earn €2,500 from painting sales', reward: 600, check: s => s.stats.salesValue >= 2500 },
  { id: 'g_r7', text: 'Receive a critic rating of 7 or more', reward: 1000, check: s => maxRating(s) >= 7 },
  { id: 'g_l2', text: 'Reach "Local Attraction" prestige', reward: 1500, check: s => s.prestige.level >= 2 },
  { id: 'g_auction', text: 'Sell a painting at the evening auction', reward: 2500, check: s => (s.stats.auctionSales || 0) >= 1 },
  { id: 'g_k10', text: 'Sell one painting for €10,000+', reward: 4000, check: s => s.stats.highestSale >= 10000 },
  { id: 'g_l3', text: 'Reach "Regional Museum" prestige', reward: 8000, check: s => s.prestige.level >= 3 },
  { id: 'g_vip', text: 'Build a VIP Collectors Lounge', reward: 8000, check: s => Object.values(s.museum.cells).some(c => c.type === 'vip') },
  { id: 'g_r8', text: 'Receive a masterpiece rating (8+)', reward: 10000, check: s => maxRating(s) >= 8 },
  { id: 'g_upper', text: 'Build an Atrium and open the upper floor', reward: 20000, check: s => Object.keys(s.museum.cells).some(k => k.startsWith('1:')) },
  { id: 'g_famous', text: 'Acquire a famous artwork at auction', reward: 25000, check: s => (s.stats.auctionWins || 0) >= 1 },
  { id: 'g_city', text: 'Move the museum to the City Centre', reward: 30000, check: s => s.museum.upgrades.location >= 1 },
  { id: 'g_k100', text: 'Sell one painting for €100,000+', reward: 50000, check: s => s.stats.highestSale >= 100000 },
  { id: 'g_l4', text: 'Reach "National Treasure" prestige', reward: 120000, check: s => s.prestige.level >= 4 },
  { id: 'g_r10', text: 'Paint a perfect 10/10 legendary masterpiece', reward: 250000, check: s => maxRating(s) >= 10 },
  { id: 'g_l5', text: 'Reach "International Landmark" prestige', reward: 600000, check: s => s.prestige.level >= 5 },
  { id: 'g_l6', text: 'Become a World-Famous Art Empire', reward: 2000000, check: s => s.prestige.level >= 6 },
];

// Daily challenges: progress is measured against values snapshotted at the start of the day.
export const CHALLENGES = [
  { id: 'c_sell', text: 'Sell {n} painting(s)', metric: 'sales', n: [1, 3], reward: 1.0 },
  { id: 'c_visitors', text: 'Welcome {n} visitors', metric: 'visitors', n: [15, 45], reward: 0.8 },
  { id: 'c_paint', text: 'Paint {n} artwork(s)', metric: 'created', n: [2, 3], reward: 0.6 },
  { id: 'c_review', text: 'Get {n} critic review(s)', metric: 'reviews', n: [1, 3], reward: 0.6 },
  { id: 'c_rating', text: 'Earn a critic rating of {n}+', metric: 'bestRatingToday', n: [5, 8], reward: 1.2 },
  { id: 'c_premium', text: 'Close a sale at ≥110% of estimate', metric: 'premiumSales', n: [1, 1], reward: 1.5 },
  { id: 'c_income', text: 'Earn {n} in ticket sales', metric: 'tickets', n: [150, 600], money: true, reward: 0.8 },
];
