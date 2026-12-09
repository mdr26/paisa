// Paisa — the app's naadan voice. Edit freely: keep the quotes and commas.
// {n} {p} {d} {left} {cover} {date} get filled in by the app.
// No jokes for rent, money for home or medical costs — those use plain words in the app itself.

export const LINES = {
  payday: [
    'Salary vannu! Ini ethra naal pidichu nilkkum ennu nokkaam.',
    'Account-il paisa vannu. Ithavana masam muzhuvan ethikkanam.',
    'Salary day! Aadyam plan, pinne party.',
  ],
  fresh: [
    'Innu ithuvare oru rupa polum poyilla. Ingane thanne pokatte.',
    'Chilavu onnum illa. Kudukka santhoshathil aanu.',
    'Fresh day. Paisa full, manassu full.',
  ],
  under: [
    'Kollaam mone! Innathekku ₹{n} ippozhum baaki.',
    'Innu nalla kanakku. ₹{n} ippozhum kayyil undu.',
    'Pishukkan alla, smart aanu. ₹{n} baaki.',
  ],
  over: [
    'Innathe quota theernnu. Ini naale kaanaam.',
    'Pocket-il ninnu SOS varunnundu.',
    'Innu kurachu kooduthal aayi. Naale onnu pidikkaam.',
  ],
  bigSpend: [
    'Ithu sherikkum venamaayirunno? 🤔',
    'Ithokke ippo venno? Salary adutha maasavum varum, ketto.',
    'Shopping mood aano? Kudukka karayunnu.',
  ],
  samePlace: [
    '{p} kkarku ninte per vare ipo ariyam.',
    '{p}-il ninakku oru kasera reserve cheythittundaavum.',
    'Ee aazhcha {n}-aamathe thavanayaa {p}. Veettil choru illey?',
  ],
  lend: [
    'Kadam kodukkunnathu nallathaa… thirichu kittiyaal.',
    'Kadam koduthu. Ini ormippikkunna joli ninakku.',
    'Nalla manassu. Pakshe date note cheythekku.',
  ],
  owedOld: [
    '{p} ithuvare thannittilla. Oru "hi" ayakkaam?',
    '{p}-nte kadam {d} divasam aayi. Chodikkaan naanikkanda.',
  ],
  payback: [
    'Kadam theerthu. Manassamadhaanam. 😌',
    'Oru bhaaram kuranju. Kollaam.',
  ],
  repaid: [
    'Paisa thirichu vannu! Lokathil nalla aalkkaar undu.',
    'Kadam thirichu kitti. Athbhutham!',
  ],
  topup: [
    'Ithu adutha aazhchathe chorinte paisa aanu, ketto.',
    'Federal-il ninnu veendum? Fixed costs kaathirikkunnu.',
    'Ee top-up plan-il illaayirunnu.',
  ],
  runwayShort: [
    'Masam theeraan {left} divasam, paisa {cover} divasathekku. Plan B?',
    'Ee speed-il {date}-nu paisa theerum. Onnu brake chavittaam?',
  ],
  runwayOk: [
    'Ee speed-il salary vare ethum. Super.',
    'Kudukka safe aanu. Ingane thanne.',
  ],
  petrol: [
    'Vandikku vishannu.',
    'Vandi kudichu. Ini odatte.',
  ],
  shock: [
    'Ithinaanu shock fund. Tension venda.',
    'Fund undayirunnathu nannaayi.',
  ],
  monthWon: [
    'Ee maasam jayichu! 🏆',
    'Salary vare ethi. Party venda, save cheyyu 😄',
  ],
  inboxEmpty: [
    'Inbox kaali. Ellaam tag cheythu. Midukkan!',
    'Onnum baaki illa. Chaaya kudikkaam.',
  ],
};

/** Pick a line for today (changes daily, stable within a day) and fill in the blanks. */
export function line(key, vars = {}, seed = new Date().toDateString()) {
  const list = LINES[key];
  if (!list?.length) return '';
  let h = 0;
  for (const c of seed + key) h = (h * 31 + c.charCodeAt(0)) | 0;
  return list[Math.abs(h) % list.length].replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}
