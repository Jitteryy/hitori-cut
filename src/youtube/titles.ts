import type { CoverWords } from './cover-words';
import { dice, kills } from './phrases';
import { plural } from './numbers';

/**
 * The titles of films, and the words that a cover puts beside each of them. The first 45 letters are all that a phone shows, so the story
 * stands there and the words for the search behind the line. The cheat of a recording is never called ours: it may be another one.
 */

/** Eliminations close together: how many, and in how many seconds by the clock of the recording. */
export type Burst = { kills: number; seconds: number };
export type Shown = { kills: number; seconds: number; recordings: number; /** What is known about the recordings (`proven`). Left out: nothing is said of it. */ whole?: boolean; sight?: boolean;
  /** The most eliminations in one of several recordings. */ best?: number; burst?: Burst; /** The longest row of eliminations with short waits. */ row?: number; /** The player had no team. */ solo?: boolean; /** What was carried out of one match, in the money of the game, read from the screen of its end. */ loot?: number };

/** Three to seven in a row, at most three seconds for each: the row that sounds best. `clocks`: the eliminations of every recording by its own clock, so different matches never make a row. */
export function burstOf(clocks: readonly (readonly number[])[]): Burst | undefined {
  return [3, 4, 5, 6, 7].map(n => ({ kills: n, seconds: Math.max(2, Math.ceil(Math.min(...clocks.flatMap(times => times.slice(n - 1).map((t, i) => t - times[i]))))) }))
    .filter(b => b.seconds <= b.kills * 3).sort((a, b) => b.kills / Math.sqrt(b.seconds) - a.kills / Math.sqrt(a.seconds))[0];
}
/** Eliminations of one recording that follow each other within so many seconds are «подряд». */
const ROW = 12;
export function rowOf(clocks: readonly (readonly number[])[]): number {
  let best = 0; for (const times of clocks) { let row = 0, last = -Infinity; for (const at of [...new Set(times)].sort((a, b) => a - b)) { row = at - last <= ROW ? row + 1 : 1; last = at; best = Math.max(best, row); } }
  return best;
}
/** Трое, троих. */
export const PEOPLE: Record<number, readonly [string, string]> = { 3: ['трое', 'троих'], 4: ['четверо', 'четверых'], 5: ['пятеро', 'пятерых'], 6: ['шестеро', 'шестерых'], 7: ['семеро', 'семерых'] };
const COUNT = ['', '', 'ДВЕ', 'ТРИ', 'ЧЕТЫРЕ', 'ПЯТЬ', 'ШЕСТЬ', 'СЕМЬ', 'ВОСЕМЬ', 'ДЕВЯТЬ', 'ДЕСЯТЬ', 'ОДИННАДЦАТЬ', 'ДВЕНАДЦАТЬ', 'ТРИНАДЦАТЬ', 'ЧЕТЫРНАДЦАТЬ', 'ПЯТНАДЦАТЬ', 'ШЕСТНАДЦАТЬ'];
export const minutesOf = (seconds: number): number => Math.round(seconds / 60);

/* Every line is a story and two covers for it. A cover goes on where its title stops and never says a word of it again. */
const lines = (text: string) => text.trim().split('\n').map(line => line.trim());
/** Boasting that is true of any film with a cheat. */
const BOLD = lines(`
  Самый НАГЛЫЙ читер в Метро. Это я = БУДЕМ / ЗНАКОМЫ = СКРОМНОСТИ / НЕТ
  Встретил читера в Метро? Это БЫЛ Я = ПОМНИШЬ / МЕНЯ? = НУ, / ПРИВЕТ
  Да, я читер. И мне НЕ СТЫДНО = И ЧТО / СДЕЛАЕШЬ? = НИКОГО / НЕ ЖАЛКО
  День читера в Метро: БЕЗ ЖАЛОСТИ = ОБЫЧНАЯ / РАБОТА = ПОЩАДЫ / НЕ БУДЕТ
  Включил читы, зашёл в Метро. Им КОНЕЦ = КТО / ПЕРВЫЙ? = ЗРЯ ОНИ / ОСТАЛИСЬ
  Честные игроки, ПРОСТИТЕ. У меня чит = ТАК / ПОЛУЧИЛОСЬ = НЕ / ОБИЖАЙТЕСЬ
  Что будет, если дать чит САМОМУ наглому? = ЗАБЕРИТЕ / ОБРАТНО = НИЧЕГО / ХОРОШЕГО
  Вот почему в Метро так БОЯТСЯ читеров = ЕСТЬ / ПРИЧИНА = БЕГИ, / ЕСЛИ УСПЕЕШЬ
  С читами в Метро я ХИЩНИК, они добыча = ОХОТА / НАЧАЛАСЬ = КТО / СЛЕДУЮЩИЙ?
  Думаешь, я профи? Нет, это ЧИТ = СЕКРЕТ / РАСКРЫТ = ЧЕСТНО / ПРИЗНАЮСЬ
  Играю с читами и НЕ СКРЫВАЮ этого = ДА, / НЕЧЕСТНО = НАГЛО / И ОТКРЫТО
  Чит включён, совесть ВЫКЛЮЧЕНА = НИКОГО / НЕ ЖАЛКО = УНИЖАЮ / ВСЕХ
  Теперь правила в Метро ПИШУ Я = НОВЫЙ / ХОЗЯИН = ЗАКОН / ЗДЕСЬ Я
  Почему я больше НЕ ИГРАЮ без читов = НАЗАД / ДОРОГИ НЕТ = ОТВЕТ / ВНУТРИ
  Один раз включишь чит и НЕ ВЫКЛЮЧИШЬ = ПРОВЕРЬ / САМ = ОЧЕНЬ / ЗАТЯГИВАЕТ
  Ты учился играть ГОДАМИ. Я включил чит = ОБИДНО, / ПОНИМАЮ = КТО / КОГО?
  Захожу в Метро, как К СЕБЕ ДОМОЙ = ХОЗЯИН / ВЕРНУЛСЯ = НЕ / ЖДАЛИ?
  Не заходи в Метро, пока Я ЗДЕСЬ = Я / ПРЕДУПРЕДИЛ = СМЕЛЫЙ? / ПОПРОБУЙ
  Попался мне в катке? СРАЗУ выходи = БЕГИ, / ПОКА МОЖЕШЬ = ТЫ / СЛЕДУЮЩИЙ
  Им нужен скилл. Мне хватает ЧИТА = ЛЕГКО / И НАГЛО = РУКИ / ОТДЫХАЮТ
  Пришёл. Включил чит. УНИЗИЛ = ВОТ И / ВСЁ = ПРОСТАЯ / РАБОТА
  Прости, бро, но у меня ЧИТЫ = СЕГОДНЯ / НЕ ТВОЙ ДЕНЬ = БЕЗ / ОБИД
  Это честно? НЕТ. Это весело? Очень = КОМУ / КАК = УНИЖАЮ / ВСЕХ
  Унижаю с читами и даже НЕ ПОТЕЮ = ЛЁГКАЯ / КАТКА = КТО / СЛЕДУЮЩИЙ?
  Смотри, что творит ЧИТ в наглых руках = ЭТО / РАЗНОС = ТАК ВООБЩЕ / МОЖНО?!
  Исповедь читера: мне всё НРАВИТСЯ = САМ / ПРИЗНАЛСЯ = СТЫДА / НОЛЬ
  Заметил меня? Уже ПОЗДНО. Я с читами = ОПОЗДАЛ / НА СЕКУНДУ = ПРОЩАЙ, / ДРУГ
  Весь твой отряд против одного ЧИТА = СИЛЫ / НЕ РАВНЫ = КТО / КОГО?
  Беги, пока я ДОБРЫЙ. У меня читы = СЧИТАЮ / ДО ТРЁХ = НЕ / УСПЕЕШЬ
  Включаю чит, и начинается ШОУ = САДИСЬ, / ПОГНАЛИ = ЗАНИМАЙ / МЕСТО
  Как играть в Метро и НИКОГО не бояться = ЕСТЬ / СПОСОБ = ПУСТЬ ОНИ / БЕГУТ
  Зачем мне удача? У меня ЧИТЫ = БЕЗ / ШАНСОВ = ВСЁ / СХВАЧЕНО
  Они играют в Метро, а я играю С НИМИ = КОШКИ- / МЫШКИ = ДОГОНЮ / ЛЮБОГО
  Сколько киллов даёт ЧИТ? Считай сам = НЕ / СБЕЙСЯ = ПАЛЬЦЕВ / НЕ ХВАТИТ
  Я включил чит, и Метро стало МОИМ = НОВЫЙ / ХОЗЯИН = ВСЕМ / ВСТАТЬ
  Лобби НЕ ГОТОВО к такому читеру = ДЕРЖИТЕСЬ / КРЕПЧЕ = ИМ СЕГОДНЯ / НЕ ПОВЕЗЛО
  Бегали спокойно, пока не встретили МЕНЯ = ДОБРЫЙ / ВЕЧЕР = КУДА / СОБРАЛИСЬ?
  Метро на лёгком уровне: включаю ЧИТ = СЛОЖНО? / НЕТ = КАК / НА КУРОРТЕ
  Они просили честную игру. Я ОТКАЗАЛ = ИЗВИНИТЕ, / НЕТ = УНИЖАЮ / ВСЕХ
  Бог Метро существует. И он С ЧИТАМИ = ВСЕМ / ВСТАТЬ = КОРОНА / МОЯ
  Худший день для честных игроков: Я В ИГРЕ = ИМ СЕГОДНЯ / НЕ ПОВЕЗЛО = ПЛОХИЕ / НОВОСТИ
  Захожу в Метро с читами. ТЕРПИТЕ = КТО / ПЕРВЫЙ? = ОТКРЫВАЙТЕ / ДВЕРЬ
  Честная игра сегодня ОТДЫХАЕТ = УНИЖАЮ / ВСЕХ = ПРАВИЛА / МОИ
  Спойлер: у меня ЧИТЫ = УГАДАЙ, / КТО ПОБЕДИТ = КОНЕЦ / ИЗВЕСТЕН
  Не ругайся, это ЧИТЫ = ВДОХ, / ВЫДОХ = НЕ / ОБИЖАЙСЯ
  Как выглядит игра С ЧИТАМИ = СМОТРИ / САМ = ВОТ / ТАК
  Меня не звали, но у меня ЧИТЫ = НЕ / ЖДАЛИ? = ДОБРЫЙ / ВЕЧЕР
  Насколько НАГЛЫМ можно быть с читами? = ПРЕДЕЛА / НЕТ = СТЫД / ВЫКЛЮЧЕН
  НЕ ПОВТОРЯЙ это без чита = ОПАСНЫЙ / НОМЕР = ТАК УМЕЮ / ТОЛЬКО Я
  Вам выпал ЧИТЕР в лобби. Это я = СОЧУВСТВУЮ, / НО НЕТ = НЕ / ПОВЕЗЛО
  За что лобби НЕНАВИДИТ читера = ЕСТЬ / ПРИЧИНА = ОБИДНО, / ПОНИМАЮ
  Читер В ХОРОШЕМ настроении = ВСЕМ / ПЛОХО = УЛЫБАЮСЬ / И СТРЕЛЯЮ
  Смотреть обидно, играть ВЕСЕЛО = СМЕШНО / ТОЛЬКО МНЕ = КОМУ / КАК
  Сыграешь против ТАКОГО читера? = СМЕЛЫЙ? / ЗАХОДИ = ТВОЙ / ХОД
  Пока ты читаешь, там уже РАЗНОС = БЕГОМ / СМОТРЕТЬ = ВСЁ / НАЧАЛОСЬ
  Сколько продержится лобби ПРОТИВ читера? = СТАВКИ / ПРИНЯТЫ = НЕДОЛГО / ОСТАЛОСЬ
  Дай читеру ствол и ОТОЙДИ = ОЙ, / ЧТО БУДЕТ = ПАТРОНОВ / НЕ ЖАЛКО
  Я не злой. У меня просто ЧИТЫ = НУ / ПОЧТИ = ЧЕСТНОЕ / СЛОВО
  Хотел быть добрым. Потом вспомнил ПРО ЧИТ = НУ, / ИЗВИНИТЕ = НЕ / ВЫШЛО
  Что чувствует лобби, когда заходит ЧИТЕР = НИЧЕГО / ХОРОШЕГО = УЖЕ / СТРАШНО`);
/** Only when the cheat is seen in the picture. */
const SIGHT = lines(`
  Спрятался? Я СМОТРЮ прямо на тебя = КУДА / СОБРАЛСЯ? = УЖЕ / В РАМКЕ
  Сидишь за углом? Я тебя УЖЕ ВИЖУ = ПРЯТАТЬСЯ / ПОЗДНО = ВЫХОДИ, / НАШЁЛ
  Рентген в Метро: вижу ВСЕХ сквозь стены = ОН ЕЩЁ / НЕ ЗНАЕТ = ПРЯТКИ / ОКОНЧЕНЫ
  Крысы, выходите. Я вас ВИЖУ = РАЗ, ДВА, / НАШЁЛ = ПРЯТКИ / ОКОНЧЕНЫ
  Почему крысы в Метро меня НЕНАВИДЯТ = Я ЗНАЮ, / ГДЕ ТЫ = СТЕНЫ / НЕ СПАСУТ
  Лучшее укрытие в Метро? Его НЕТ = ВИЖУ / КАЖДОГО = ПЛОХИЕ / НОВОСТИ
  Вот что видит ЧИТЕР, когда ты прячешься = ТЫ / В РАМКЕ = СТЕНЫ / ПРОЗРАЧНЫЕ
  Угадай, кто за стеной. А я УЖЕ ЗНАЮ = ВИЖУ ТЕБЯ / НАСКВОЗЬ = ТУК-ТУК, / ОТКРЫВАЙ
  Метро глазами читера: стен НЕТ = ВРАГИ / В РАМКАХ = ВИЖУ ТЕБЯ / НАСКВОЗЬ
  Засада на меня? Я вижу её ЗАРАНЕЕ = СЮРПРИЗА / НЕ БУДЕТ = СТЕНЫ / НЕ МЕШАЮТ
  Прятки с читером: у них НЕТ ШАНСОВ = Я / ВОЖУ = ВИЖУ / КАЖДОГО
  Они НЕ ЗНАЛИ, что я вижу сквозь стены = СЮРПРИЗ / УДАЛСЯ = ПРЯТКИ / ОКОНЧЕНЫ
  Они думали, что спрятались. А у меня ЧИТЫ = ВИЖУ / КАЖДОГО = НАИВНЫЕ / РЕБЯТА
  Стена есть, толку НЕТ = ВИЖУ ТЕБЯ / НАСКВОЗЬ = ПРЯТАТЬСЯ / ПОЗДНО
  Сидит тихо и думает, что его НЕ ВИДНО = ОЧЕНЬ / ЗРЯ = ПРИВЕТ / ИЗ-ЗА СТЕНЫ
  Угол держит он, а вижу его ТОЛЬКО Я = СТЕНА / НЕ СПАСЛА = ПЛОХОЕ / МЕСТО
  Он ждал меня за углом. Я ВСЁ ВИДЕЛ = ЗАСАДА / НЕ УДАЛАСЬ = СЮРПРИЗ / ОТМЕНЁН
  Зачем слушать шаги, если врага ВИДНО? = НАУШНИКИ / НЕ НУЖНЫ = СТЕНЫ / НЕ МЕШАЮТ
  Враг ещё идёт, а я его УЖЕ ЖДУ = ВИЖУ / ИЗДАЛЕКА = ДОБРО / ПОЖАЛОВАТЬ
  Как спрятаться от читера в Метро? НИКАК = ВИЖУ / СКВОЗЬ СТЕНЫ = ПЛОХИЕ / НОВОСТИ
  Читер видит тебя РАНЬШЕ, чем ты его = ПРИВЕТ / ИЗ-ЗА СТЕНЫ = СТЕНЫ / НЕ ПОМОГУТ
  Врагов вижу, совести НЕТ = СТЕНЫ / ПРОЗРАЧНЫЕ = СТЫД / ВЫКЛЮЧЕН
  Играю так, будто стен НЕТ = ВИЖУ / КАЖДОГО = ПРЯТКИ / ОКОНЧЕНЫ
  Знаю, кто за дверью, ЕЩЁ ДО ТОГО, как открою = ВИЖУ ТЕБЯ / НАСКВОЗЬ = ДЫШИ / ТИШЕ
  Засады в Метро больше НЕ РАБОТАЮТ = ВИЖУ / ЗАРАНЕЕ = СЮРПРИЗА / НЕ БУДЕТ`);

/** Stories by what they are about, with their covers. A number is only there when it was counted in this film, and a story without its fact is not told. */
function told({ kills: n, seconds, recordings, whole, sight, best = 0, burst, row = 0, solo, loot = 0 }: Shown): string[][] {
  const minutes = minutesOf(seconds), k = kills(n)[1], K = k.toUpperCase(), long = `${minutes} ${plural(minutes, 'минута', 'минуты', 'минут')}`, within = `${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')}`, every = n ? Math.ceil(seconds / n) : 0;
  const many = recordings > 1, matches = `${recordings} ${plural(recordings, 'катка', 'катки', 'каток')}`, B = kills(best)[1].toUpperCase(), all: string[][] = [BOLD];
  if (sight) all.push(SIGHT);
  if (n >= 5) all.push([
    `${k}, и я только РАЗОГРЕЛСЯ = ЕЩЁ / ХОЧУ = КТО / СЛЕДУЮЩИЙ?`, `${k} с читами. Честно? НЕТ = ЗАТО / КРАСИВО = И ЧТО / СДЕЛАЕШЬ?`, `Минус ${n}. И мне ни капли НЕ СТЫДНО = НИКОГО / НЕ ЖАЛКО = СОВЕСТЬ / СПИТ`,
    `${k} и НИ ОДНОГО извинения = СКРОМНОСТИ / НЕТ = ПРОСТИ, / УВЛЁКСЯ`, `Как я сделал ${K} и не вспотел = ВЕСЬ / СЕКРЕТ = РУКИ / ОТДЫХАЮТ`, `Обещал не наглеть. И вот ${K} = НУ НЕ / СДЕРЖАЛСЯ = САМО / ПОЛУЧИЛОСЬ`,
    `Они бегут, а я считаю: ${K} = ДАЛЕКО / НЕ УЙТИ = СБИЛСЯ? / СНАЧАЛА`, `${k}: читер против ВСЕГО Метро = НЕРАВНЫЙ / БОЙ = КТО / ОСТАЛСЯ?`, `Досчитай до ${n} и НЕ МОРГАЙ = СМОТРИ / ВНИМАТЕЛЬНО = ОЧЕНЬ / БЫСТРО`,
    `${n} ${plural(n, 'причина', 'причины', 'причин')} НЕ ЗАХОДИТЬ ко мне в катку = Я / ПРЕДУПРЕДИЛ = СМЕЛЫЙ? / ПОПРОБУЙ`, `${k} за одно видео. Читер В УДАРЕ = НЕ / ОСТАНОВИТЬ = ТОРМОЗОВ / НЕТ`, `Норма читера на сегодня: ${K} = ПЛАН / ВЫПОЛНЕН = БЕЗ / ВЫХОДНЫХ`,
    `Хотел поиграть спокойно. Вышло ${K} = ИЗВИНИТЕ, / УВЛЁКСЯ = САМО / ПОЛУЧИЛОСЬ`, `Сижу, болтаю и забираю ${K} = МЕЖДУ / ДЕЛОМ = ЛЕГКО / И НАГЛО`, `${k}. Честных НОЛЬ = ЗАТО / КРАСИВО = СОВЕСТЬ / СПИТ`,
    `Откуда ${k}? Из ЧИТА = СЕКРЕТ / РАСКРЫТ = ЧЕСТНО / ПРИЗНАЮСЬ`, `${k}. Можешь ПЕРЕСЧИТАТЬ = НЕ / ВЕРИШЬ? = ПРОВЕРЬ / МЕНЯ`, `Какой килл ЛУЧШИЙ из ${n}? = ВЫБИРАЙ / САМ = ПИШИ / ВРЕМЯ`,
    `${n} ${plural(n, 'раз', 'раза', 'раз')} «ну как так?». Это ЧИТЫ = ОБИДНО, / ПОНИМАЮ = НЕ / ОБИЖАЙСЯ`, ...n > 20 ? [`Пальцев не хватит: ${K} = НЕСИ / КАЛЬКУЛЯТОР = СБИЛСЯ? / СНАЧАЛА`] : [], ...n < 15 ? [`Всего ${k}, зато КАКИЕ = КАЧЕСТВО / ВАЖНЕЕ = МАЛО? / СМОТРИ`] : [],
  ]);
  if (n >= 5 && minutes >= 3) all.push([
    `${k} за ${within}. Вот что делает ЧИТ = НЕ / ОСТАНОВИТЬ = ТАК ВООБЩЕ / МОЖНО?!`, `${long}, ${k}, НОЛЬ стыда = СОВЕСТЬ / СПИТ = НИКОГО / НЕ ЖАЛКО`, `Дай мне чит и ${within}. Будет ${K} = СПОРИМ? / ПОГНАЛИ = СДЕРЖАЛ / СЛОВО`, `${long}, ${k}, СКУЧАТЬ некогда = ЧАЙ / ОСТЫНЕТ = БЕЗ / ПЕРЕРЫВА`,
    ...every <= 30 ? [`Килл каждые ${every} ${plural(every, 'СЕКУНДУ', 'СЕКУНДЫ', 'СЕКУНД')} в среднем. Это чит = ЗАСЕКАЙ / ВРЕМЯ = БЕЗ / ПЕРЕРЫВА`] : [],
  ]);
  const people = burst && PEOPLE[burst.kills];
  if (burst && people) {
    const [they, them] = people, s = burst.seconds, S = plural(s, 'СЕКУНДУ', 'СЕКУНДЫ', 'СЕКУНД'), Them = them[0].toUpperCase() + them.slice(1);
    all.push([
      `Было ${they}. Прошло ${s} ${plural(s, 'секунда', 'секунды', 'секунд')}. НИКОГО = КУДА ВСЕ / ДЕЛИСЬ? = ПУСТО / И ТИХО`, `Моргнёшь и ПРОПУСТИШЬ: минус ${burst.kills} за ${s} ${S.toLowerCase()} = СМОТРИ / ВНИМАТЕЛЬНО = ОЧЕНЬ / БЫСТРО`,
      `${kills(burst.kills)[1]} за ${s} ${S}. Они не поняли = ЧТО / ЭТО БЫЛО? = СЛИШКОМ / БЫСТРО`, `Вынес ${them} за ${s} ${S} и пошёл дальше = ПРОСТАЯ / РАБОТА = КТО / СЛЕДУЮЩИЙ?`, `${Them} за ${s} ${S.toLowerCase()}? С читами ЛЕГКО = БЕЗ / РАЗМИНКИ = ПРОВЕРЬ / САМ`,
    ]);
  }
  if (row >= 5) all.push([
    `Остановите читера: уже ${row} ПОДРЯД = КТО / РИСКНЁТ? = ПОЗДНО, / РАЗОГНАЛСЯ`, `Первый. Второй. И так ДО ${row} = ЦЕПНАЯ / РЕАКЦИЯ = ОДИН / ЗА ДРУГИМ`, `${kills(row)[1]} НА ОДНОМ дыхании = ДЫШАТЬ / НЕКОГДА = БЕЗ / ПАУЗЫ`, `Читер разогрелся: ${kills(row)[1]} ПОДРЯД = СТАЛО / ГОРЯЧО = ТОРМОЗОВ / НЕТ`,
  ]);
  if (minutes >= 5) all.push([
    `${long} играю с читами В ОТКРЫТУЮ = НАГЛО / И ДОЛГО = НИКОГО / НЕ ЖАЛКО`, `${long}, после которых ты ЗАХОЧЕШЬ чит = ПРОВЕРЬ / СЕБЯ = ОЧЕНЬ / ЗАТЯГИВАЕТ`, `${long} БЕЗ ПОЩАДЫ: играю с читами = КТО / ОСТАЛСЯ? = БУДЕТ / ГРОМКО`, `${long} из жизни НАГЛОГО читера = ОБЫЧНАЯ / РАБОТА = УНИЖАЮ / ВСЕХ`,
    `Выжить со мной ${within}? УДАЧИ = СПОРИМ, / НЕ СМОЖЕШЬ = БЕЗ / ШАНСОВ`, `${long}, за которые мне НЕ СТЫДНО = СКРОМНОСТИ / НОЛЬ = НИКОГО / НЕ ЖАЛКО`, `Посмотри ${within} и попробуй НЕ ЗАХОТЕТЬ чит = СПОРИМ, / НЕ СМОЖЕШЬ = ОЧЕНЬ / ЗАТЯГИВАЕТ`, `Налей чай: ${long} РАЗНОСА = САДИСЬ, / ПОГНАЛИ = БУДЕТ / ШУМНО`,
  ]);
  if (recordings > 2) all.push([
    `${matches} с читами. В какой я НАГЛЕЕ? = ПИШИ / НОМЕР = ВЫБИРАЙ / САМ`, `${matches} с читами и НОЛЬ жалости = КТО / СЛЕДУЮЩИЙ? = БЕЗ / ПЕРЕРЫВА`, ...COUNT[recordings] ? [`Зашёл на одну катку. Сыграл ${COUNT[recordings]} = НЕ / УДЕРЖАЛСЯ = УЖЕ / УТРО`] : [], `${matches}, и в каждой Я ГЛАВНЫЙ = ВСЕМ / ВСТАТЬ = НОВЫЙ / ХОЗЯИН`,
    'Ещё одна катка, и я спать. Я СОВРАЛ = УЖЕ / УТРО = ПОСЛЕДНЯЯ! / ЧЕСТНО', 'Катка за каткой: читера НЕ ОСТАНОВИТЬ = ТОРМОЗОВ / НЕТ = КТО / РИСКНЁТ?', `${matches} в одном видео: унижаю ВЕЗДЕ = НИКУДА / НЕ ДЕТЬСЯ = НИКОГО / НЕ ЖАЛКО`, 'Одной катки с читами мне МАЛО = ЕЩЁ / ХОЧУ = НЕ / УСТАЮ',
    `Выбери ЛУЧШУЮ катку из ${recordings} = ПИШИ / НОМЕР = КАКАЯ / ТВОЯ?`, ...n >= 15 ? [`${matches}, ${k}, ОДИН наглец = СКРОМНОСТЬ / НЕ НАЙДЕНА = НУ КАК, / НРАВИТСЯ?`] : [],
    ...best >= 8 && best < n ? [`${B} в одной катке. И это НЕ ВСЁ = СМОТРИ / ДО КОНЦА = САДИСЬ, / ПОГНАЛИ`, `Сделал ${B} и пошёл в следующую катку = ПРОСТАЯ / РАБОТА = НЕ / УСТАЮ`, `Лучшая катка: ${B}. Угадай, какая = НЕ / ПОДСКАЖУ = ПИШИ / НОМЕР`] : [],
  ]);
  if (whole && !many) all.push(['Целая катка с читами: от начала до КОНЦА = САДИСЬ, / ПОГНАЛИ = БУДЕТ / ШУМНО', 'Показываю ВСЮ катку с читами = БЕЗ / СЕКРЕТОВ = СМОТРИ / САМ', 'Вся катка читера. Смотри, КАК НАДО = УРОК / НАГЛОСТИ = УЧИСЬ / У МАСТЕРА', ...n >= 5 ? [`${k} за одну катку. У меня ЧИТЫ = ЛОББИ / ТЕРПИТ = ВОТ ЭТО / ЗАХОД`, `За одну катку ${K}. И мне МАЛО = ЕЩЁ / ХОЧУ = КТО / СЛЕДУЮЩИЙ?`] : []]);
  if (solo) all.push(['Один против ВСЕХ. Но у меня чит = НЕРАВНЫЙ / БОЙ = КТО / КОГО?', 'Соло против сквадов: чит РЕШАЕТ = КТО / КОГО? = ИХ МНОГО, / Я ТУТ', 'Их отряд, а я один. Им НЕ ПОВЕЗЛО = СОЧУВСТВУЮ, / НО НЕТ = КТО / ПЕРВЫЙ?', 'Сквад против ОДНОГО читера = СИЛЫ / НЕ РАВНЫ = НЕЧЕСТНО? / ДА', 'Соло против сквадов С ЧИТАМИ: кто кого? = СТАВКИ / ПРИНЯТЫ = УГАДАЙ, / КТО ПОБЕДИТ', 'Зачем мне отряд? У меня ЧИТ = САМ / СПРАВЛЮСЬ = НЕРАВНЫЙ / БОЙ']);
  // Rounded down: never more than the screen said.
  if (loot >= 1e5 && loot < 1e8) {
    const million = loot >= 1e6, tenths = Math.floor(loot / 1e5), n = million ? Math.floor(tenths / 10) : Math.floor(loot / 1e3), rest = million ? tenths % 10 : 0, much = `${n}${rest ? `,${rest}` : ''} ${million ? rest ? 'МИЛЛИОНА' : plural(n, 'МИЛЛИОН', 'МИЛЛИОНА', 'МИЛЛИОНОВ') : plural(n, 'ТЫСЯЧА', 'ТЫСЯЧИ', 'ТЫСЯЧ')}`;
    all.push([
      `Вынес с читами ${much.replace(/ТЫСЯЧА$/, 'ТЫСЯЧУ')} и не извинился = РЮКЗАК / ТРЕЩИТ = СПАСИБО / ЗА ПОДАРКИ`, `Выхожу из Метро, а в рюкзаке ${much} = ВСЁ / СВОЁ НЕСУ = КТО / БОГАЧ?`, `${much} за катку. Честно заработал? НЕТ = ЛЁГКИЕ / ДЕНЬГИ = ВСЁ / УНЁС`,
      `В рюкзаке ${much}. Спасибо, ЧИТ = УНЁС / ВСЁ = БОГАТО / ЖИВУ`, `Они собирали, а вынес Я: ${much} = СПАСИБО / ЗА ПОДАРКИ = ВСЁ / ДО КОПЕЙКИ`,
    ]);
  }
  return all;
}
const storyIn = (line: string) => line.split(' = ')[0];
export const stories = (shown: Shown): string[][] => told(shown).map(group => group.map(storyIn));

/** The story without its numbers and without what stands behind the line: «трое за 6 секунд» and «пятеро за 14 секунд» are one. */
const NUMBER = new RegExp(`\\d+(?:,\\d+)?(?: [а-яё]+)?|(?<![а-яё])(?:${[...Object.values(PEOPLE).flat(), ...COUNT.filter(Boolean)].join('|')})(?![а-яё])`, 'gi');
export const storyOf = (title: string): string => title.split(' | ')[0].replace(NUMBER, '#').toLowerCase();
let covers: Map<string, CoverWords[]> | undefined;
/** The words that were written for the cover beside this title. None for a title from somewhere else. */
export function coversFor(title: string): CoverWords[] {
  const known = { kills: 25, seconds: 640, sight: true, best: 11, burst: { kills: 3, seconds: 6 }, row: 6 };
  covers ??= new Map([told({ ...known, recordings: 6 }), told({ ...known, kills: 9, seconds: 200, recordings: 1, whole: true, solo: true, loot: 4_700_000 })].flat(2).map(line => [storyOf(storyIn(line)), line.split(' = ').slice(1).map(pair => { const [top, bottom] = pair.split(' / '); return { top, bottom }; })]));
  return covers.get(storyOf(title)) ?? [];
}

/** «Чит», «читер», but not «читаешь» and «считай». */
const CHEAT = /(?<![а-яё])чит(?!а[еюй])/i;
/** Behind the line stand the words people search for, and none that the story has said. */
const tailsOf = (story: string): string[] => {
  const cheat = CHEAT.test(story), metro = /метро/i.test(story);
  return cheat ? metro ? ['PUBG Metro Royale', 'Metro Royale PUBG Mobile', 'Metro Royale'] : ['Метро Рояль', 'Метро Рояль PUBG Mobile', 'Метро Рояль ПАБГ Мобайл'] : metro ? ['Metro Royale с читами', 'Metro Royale читы', 'PUBG Metro Royale с читами'] : ['Метро Рояль с читами', 'Читы Метро Рояль', 'Метро Рояль читы', 'PUBG Метро Рояль с читами'];
};
const startOf = (title: string) => /[а-яёa-z]+|\d/i.exec(title)?.[0].toLowerCase() ?? '';
/** So many titles in a row begin differently. */
const APART = 4;

/** The title of a film: at most 80 letters, never one of `before`, and an old story only when all others were told. A small kind of stories rests for some films, so that the channel does not tell the same fact again and again. */
export function filmTitle(shown: Shown, seed = 1, before: readonly string[] = []): string {
  const next = dice(seed ^ 0x2f6e2b1), mixed = <T,>(list: readonly T[]): T[] => list.map(v => ({ v, order: next() })).sort((a, b) => a.order - b.order).map(o => o.v);
  const taken = new Set(before), past = before.map(storyOf), age = new Map(past.map((s, i) => [s, before.length - i])), latest = before.slice(-APART).map(startOf);
  const all = mixed(stories(shown).flatMap(group => { const keys = new Set(group.map(storyOf)), last = past.reduce((at, s, i) => keys.has(s) ? i : at, -Infinity), rested = before.length - last > Math.min(8, Math.ceil(24 / group.length)); return group.map(story => ({ story, rested })); }))
    .flatMap(({ story, rested }) => mixed(tailsOf(story)).map(tail => ({ story, rested, title: `${story} | ${tail}` }))).filter(t => t.title.length <= 80);
  const open = all.filter(t => !taken.has(t.title)), fresh = open.filter(t => !age.has(storyOf(t.story))), apart = fresh.filter(t => !latest.includes(startOf(t.story)));
  const found = apart.find(t => t.rested) ?? apart[0] ?? fresh.find(t => startOf(t.story) !== latest[latest.length - 1]);
  if (found) return found.title;
  // Every story was told: the one of the longest ago comes back with other words behind it.
  const old = open.filter(t => !latest.includes(startOf(t.story))).sort((a, b) => (age.get(storyOf(b.story)) ?? Infinity) - (age.get(storyOf(a.story)) ?? Infinity))[0];
  return old?.title ?? `${all[0].story} | Метро Рояль, часть ${before.length + 1}`;
}
