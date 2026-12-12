/**
 * Names the name maker must never give. Sounds are put together by chance, so now and then they
 * spell a slur or the name of a real movement of hatred in one of the world's large languages.
 * A name caught here is drawn again from the same stream, so a seed still gives the same names
 * every time. Spelled the way the name maker spells.
 */

/** Never as a whole word, alone or as a plural. */
const WORDS = new Set(
  (
    'abo bicha boche boshe chamar ching chink chong choot chuhra chura daesh dago daish duche fashi fasho furer gaijin gomik gomiko goyim guido hamas hapa ' +
    'heil heila hutiya japa japo kafer kaffir kafir kahane kanaka kanake khach khohol khokhol kike klan koon kuli kulie kunta makak makaka makake malaun ' +
    'maricon marikon mulata mulato naz naza naze nazo negar nege neger negra negre negro pake paki pakia pede pedik pidar pidor polak polaka polake puta ' +
    'puto rafida rafidi rafidia raheto rital sambo shvarts sieg sudaka taliban tapete tranni tsigan tsigane viado wog wop yid yidi yido yupin yutre zanj ' +
    'zhid zhido zigan'
  ).split(' '),
);
/** Never anywhere in a word. */
const PARTS = /naz+i|nasism|nig+[aeou]|fag+o|hitl|himl|fash?is|gestap|usta?sh|totenk/;

export function unsayable(name: string): boolean {
  const low = name.toLowerCase();
  for (const word of [...low.split(/[^a-z]+/), low.replace(/[^a-z]+/g, '')]) {
    if (!word) continue;
    if (PARTS.test(word) || WORDS.has(word) || WORDS.has(`${word}s`) || (word.endsWith('s') && WORDS.has(word.slice(0, -1)))) return true;
  }
  return false;
}
