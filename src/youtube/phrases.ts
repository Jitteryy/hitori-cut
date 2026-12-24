import type { Line } from './contracts';
import { cardinal, ordinal, plural } from './numbers';

/**
 * What the narrator says. Two rules: a phrase states only what the detector counted or what is always true, and nothing about
 * an outcome is said before it is seen. «Мы» is whoever plays, so no phrase needs to know who that is.
 * Written as `текст | НАДПИСЬ`: a plus stands before the stressed vowel, {слова} are numbers with their cases, see `wordsOf`.
 */

/** What can be counted aloud about one place of the video. */
export type Told = {
  /** Confirmed eliminations of this fight, and the whole seconds in which they came. */
  kills: number; span: number;
  knocks: number;
  /** Everything counted so far, this fight included. */
  total: number;
  /** Seconds from the first shot to the result. */
  fire: number;
  /** Seconds of the recording without an elimination. */
  wait: number;
  /** The whole video. */
  all: number; recordings: number;
  /** Seconds since the elimination before, eliminations that are still to come, and seconds from a knock to its elimination. */
  gap?: number; rest?: number; down?: number;
};
export const NOTHING: Told = { kills: 0, span: 0, knocks: 0, total: 0, fire: 0, wait: 0, all: 0, recordings: 1 };

const TEXTS = {
  /* ---- the first seconds: a fight whose end comes later ---- */
  teaser: `
    Зап+омни +этот мом+ент. Чем он к+ончится, пок+ажем в конц+е. | ЗАПОМНИ МОМЕНТ
    +Это л+учший бой за всё в+идео. По+этому он б+удет посл+едним. | ЛУЧШИЙ БОЙ
    Вот +этот бой ст+оит дожд+аться. Он в с+амом конц+е.
    Смотр+и вним+ательно. Разв+язка б+удет в фин+але. | РАЗВЯЗКА В ФИНАЛЕ
    А здесь нажмём п+аузу. Продолж+ение в фин+але. | ПАУЗА
    Стоп. До +этого м+еста ещё н+адо дойт+и. | СТОП
    Сейч+ас здесь ст+анет гр+омко. Но об +этом п+озже.
    Начнём с конц+а. Т+олько разв+язку пок+а не пок+ажем. | НАЧНЁМ С КОНЦА`,
  teaserSight: `
    Враг+а в+идно зар+анее. Разв+язка в фин+але. | ВИДНО ЗАРАНЕЕ
    Подсв+етка включен+а, враг на экр+ане. Досмотр+и до конц+а. | ДОСМОТРИ
    Подсв+етка ег+о уж+е сдал+а. Чем всё к+ончилось, пок+ажем в конц+е. | ПОДСВЕТКА СДАЛА`,

  /* ---- hello ---- */
  hello: `
    Всем прив+ет! План прост+ой: зашл+и, нашл+и, забр+али.
    Прив+ет! Вперед+и {allKills}. Счит+ай вм+есте со мной. | СЧИТАЙ
    +Это Метр+о Ро+яль. К+иллов пок+а ноль. Сейч+ас испр+авим.
    Добр+о пож+аловать в Метр+о. Лут подождёт, снач+ала бой.
    Прив+ет! Я говор+ю, п+ушка раб+отает. По+ехали.
    Сег+одня в Метр+о без д+олгих заб+егов. Т+олько то, р+ади чег+о сюд+а х+одят.
    Метр+о Ро+яль. Вод+ы нет, беготн+и почт+и нет, {allKills} есть.
    Устр+аивайся. Сейч+ас б+удет Метр+о, и б+удет гр+омко.
    Прив+ет! Сег+одня пок+азываем Метр+о без остан+овок и без перес+адок.`,
  helloMany: `
    Прив+ет! Сег+одня {records} из Метр+о. С+амая зл+ая в конц+е.
    {Records}, одн+о Метр+о. Погн+али.
    Всем прив+ет! З+аписей сег+одня н+есколько, скуч+ать н+екогда.
    Прив+ет! Собр+али в одн+о в+идео {records}. Вперед+и {allKills}.`,
  helloSight: `
    Прив+ет! Сег+одня в Метр+о игр+аем с подсв+еткой. Смотр+и, что +это мен+яет.
    +Это Метр+о Ро+яль, т+олько пр+ятаться здесь беспол+езно. Сейч+ас поймёшь, почем+у.
    Всем прив+ет! Подсв+етка включен+а, враг+ов в+идно зар+анее. Погн+али.
    Так в+ыглядит Метр+о, когд+а спр+ятаться нельз+я. Погн+али смотр+еть.`,

  /* ---- a new chapter: whether it is the same raid or another one, nobody knows ---- */
  next: `
    Сл+едующая з+апись. Пр+авила те же.
    +Едем д+альше. Н+овая з+апись, н+овые знак+омства.
    Мен+яем з+апись. Прив+ычки те же.
    Друг+ая з+апись. Счёт продолж+ается.
    Идём д+альше. З+апись друг+ая, зад+ача та же.
    Метр+о то же, з+апись друг+ая.
    Перел+истываем. Д+альше н+овая з+апись.
    Н+овая з+апись, а настро+ение ст+арое.
    Сл+едующая ст+анция. Посм+отрим, кто на перр+оне.
    Разм+инка ок+ончена. Сл+едующая з+апись.
    Смен+или з+апись. Зад+ача ст+арая.`,
  more: `
    Продолж+аем. Дом+ой пок+а р+ано.
    Расслабл+яться р+ано. +Это ещё не всё.
    Идём д+альше. Здесь ещё есть с кем поговор+ить.
    Продолж+аем. Т+ихо здесь не б+удет.
    Перед+ышка ок+ончена. Погн+али д+альше.
    Та же з+апись, друг+ие угл+ы.
    +Едем д+альше. Остан+овка неск+оро.
    Втор+ое дых+ание. Злость св+ежая.
    П+оезд идёт д+альше. Там т+оже гр+омко.
    Перер+ыва не б+удет. +Едем.
    Погн+али д+альше, здесь ещё не всё.
    Зах+одим на сл+едующий круг.
    Идём д+альше, патр+оны ещё нужн+ы.`,
  final: `
    А вот тот с+амый бой из нач+ала. Теп+ерь целик+ом. | ФИНАЛ
    Фин+ал. П+омнишь нач+ало в+идео? См+отрим до конц+а. | ФИНАЛ
    Возвращ+аемся к п+ервым сек+ундам. Теп+ерь с разв+язкой.
    Вот р+ади +этого б+оя всё и начин+алось.
    Ост+ался гл+авный бой. Тот, что был в с+амом нач+але. | ГЛАВНЫЙ БОЙ
    Об+ещанный мом+ент. Теп+ерь без п+аузы.`,
  /** The video began without a look at this fight. */
  finalPlain: `
    Ост+ался гл+авный бой. | ГЛАВНЫЙ БОЙ
    С+амое с+ильное напосл+едок. | НАПОСЛЕДОК
    Посл+едний бой. С+амый ж+ирный. | ФИНАЛ`,

  /* ---- before the first shot ---- */
  before: `
    Т+ихо. Здесь кт+о-то есть.
    Теп+ерь вним+ательно. Сейч+ас начнётся.
    Так, а вот +это уж+е не декор+ация.
    Ком+у-то сейч+ас ст+анет т+есно.
    Приц+ел +ищет, с кем поздор+оваться.
    Смотр+и в центр экр+ана. Остальн+ое подождёт.
    Вот теп+ерь начин+ается разгов+ор.
    Спок+ойно. Спеш+ить н+екуда.
    Прог+улка зак+ончилась. Теп+ерь раб+ота.
    А вот и г+ости.
    Вперед+и кт+о-то есть. См+отрим.
    П+алец на сп+уске. Ждём мом+ент.
    Сек+унда тишин+ы. Посл+едняя.
    Сейч+ас познак+омимся.
    Встреч+аем гост+ей. Чай не предлаг+аем.
    Не морг+ай.
    Сл+ушай. Сейч+ас б+удет стрельб+а.
    С+амое вр+емя снять с предохран+ителя.
    Дв+ери сейч+ас откр+оются. Ком+у-то л+учше не вход+ить.
    Тут л+учше не тормоз+ить.
    Сейч+ас б+удет разгов+ор без слов.
    Остор+ожно. Здесь не одн+и мы.
    Кто не спр+ятался, мы не винов+аты.
    Сл+едующие сек+унды л+учше не пропуск+ать.
    Всё вним+ание на приц+ел.
    Вдох. В+ыдох. Раб+отаем.
    Обстан+овка накал+яется.
    Враг гд+е-то вперед+и.`,
  beforeSight: `
    Спр+ятаться не в+ыйдет. У подсв+етки друг+ое мн+ение. | ДРУГОЕ МНЕНИЕ
    Подсв+етка ег+о уж+е сдал+а. Ост+алось приц+елиться. | УЖЕ ВИДНО
    Враг уж+е на экр+ане. Он об +этом не зн+ает. | ОН НЕ ЗНАЕТ
    В+идишь подсв+етку? +Это не украш+ение, +это челов+ек.
    Об+ычный игр+ок прошёл бы м+имо. А мы ег+о в+идим.
    Кто п+ервый ув+идел, тот и прав. Ув+идели мы. | УВИДЕЛИ МЫ
    Ег+о в+идно зар+анее. В +этом весь ф+окус.
    Без чит+а пришл+ось бы гад+ать. А так мы пр+осто ждём.
    Подсв+етка не стрел+яет. Он+а подск+азывает, куд+а смотр+еть.
    Он м+ожет идт+и куд+а уг+одно. Мы всё равн+о в+идим.
    Сюрпр+из не пол+учится: ег+о уж+е в+идно.
    Ст+ены, дв+ери, куст+ы. Подсв+етке всё равн+о.
    Он ещё д+умает, что у нег+о есть вр+емя.
    Знак+омься: враг. Подсв+етка уж+е всё рассказ+ала.
    Пр+ятки зак+ончились. Подсв+етка нашл+а п+ервой.
    Подсв+етка м+олча пок+азывает: он там.
    Мы зн+аем, где он. Остальн+ое уж+е д+ело т+ехники. | МЫ ЗНАЕМ, ГДЕ ОН
    Пр+ятаться тут беспол+езно. Ег+о в+идно. | ЕГО ВИДНО
    Стен+а или дверь? Подсв+етке не меш+ает.
    Укр+ытие тут не спас+ает. Ег+о уж+е в+идно.`,
  again: `
    Не расслабл+яемся. Тут ещё кт+о-то есть.
    Перед+ышки не б+удет.
    +Это ещё не всё.
    И ср+азу сл+едующий.
    Стоп, р+ано р+адоваться.
    Держ+и приц+ел. Продолж+аем.
    А вот и ещё од+ин.
    Без п+аузы. Д+альше.
    Р+ано выдых+ать.
    Конв+ейер не остан+авливаем.
    И +это не посл+едний.
    Темп не сбавл+яем.
    Тут ж+арко. Продолж+аем.`,

  /* ---- one elimination ---- */
  one: `
    Есть! М+инус од+ин. | МИНУС ОДИН
    Гот+ов. Кто сл+едующий? | КТО СЛЕДУЮЩИЙ
    Всё, разгов+ор ок+ончен.
    И лёг. Счётчик дов+олен.
    Ег+о рейд зак+ончился здесь. | РЕЙД ОКОНЧЕН
    Кон+ечная. П+оезд д+альше не идёт. | КОНЕЧНАЯ
    Остор+ожно, дв+ери закрыв+аются.
    Вот и познак+омились.
    Ещё одн+о своб+одное м+есто в Метр+о.
    Спас+ибо за уч+астие. | СПАСИБО ЗА УЧАСТИЕ
    +Этот уж+е никуд+а не спеш+ит.
    Ч+исто. Д+аже доб+авить н+ечего. | ЧИСТО
    Од+ин есть. Идём д+альше.
    Поп+али куд+а н+адо.
    Килл. Без л+ишних слов. | КИЛЛ
    Кт+о-то сейч+ас см+отрит на экр+ан см+ерти.
    Б+ыло т+есно, ст+ало своб+однее.
    М+инус од+ин. Д+альше по сп+иску. | МИНУС ОДИН
    Н+адо б+ыло сид+еть д+ома.
    Зап+исываем. Сл+едующий.
    Ем+у в л+обби, нам д+альше. | В ЛОББИ
    На од+ин вопр+ос м+еньше.
    Сн+яли с маршр+ута. Без возвр+ата бил+ета.
    М+инус сос+ед. | МИНУС СОСЕД
    +Этот своё отб+егал.
    Приц+ел дов+олен, враг не +очень.
    Сошёл р+аньше сво+ей ст+анции.
    Вопр+ос закр+ыт. | ВОПРОС ЗАКРЫТ
    Не повезл+о. Быв+ает.
    Отдых+ай, бо+ец. | ОТДЫХАЙ
    Гот+ово. Кто там ещё в +очереди?
    В тонн+еле ст+ало на одног+о м+еньше.
    Вычёркиваем. | ВЫЧЁРКИВАЕМ
    Поздор+овались и попрощ+ались. | ПОПРОЩАЛИСЬ
    Был враг, стал стат+истикой.
    Бил+ет в л+обби. В од+ин кон+ец. | БИЛЕТ В ЛОББИ
    Раб+ота сд+елана. Идём д+альше.
    Конкур+ентов ст+ало м+еньше.
    Аккур+атно. Без сует+ы.
    Счётчик сказ+ал спас+ибо.`,
  quick: `
    {Fire} стрельб+ы, и всё. | БЫСТРО
    От п+ервого в+ыстрела до к+илла {fire}. | {FIRE}
    Б+ыстро. П+уля экон+омит вр+емя.
    Вот +это ск+орость. Почт+и как курь+ер.
    Раз, и гот+ово. | РАЗ, И ГОТОВО
    Договор+ились б+ыстро. | БЫСТРО
    Д+олго разгов+аривать не ст+али.
    Без предисл+овий. Ср+азу по д+елу.`,
  slow: `
    Упр+ямый поп+ался. Но и он лёг. | УПРЯМЫЙ
    С +этим пришл+ось повоз+иться.
    Д+олго. Зат+о надёжно.
    Не ср+азу, но уговор+или. | УГОВОРИЛИ
    Терп+ения хват+ило. Патр+онов т+оже.
    Разгов+ор затян+улся, но зак+ончился как н+адо.`,
  nth: `
    Вот и {nth}. Счёт идёт. | УЖЕ {TOTAL}
    +Это уж+е {nth}. Счётчик раб+отает. | УЖЕ {TOTAL}
    {Nth}. Кто счит+ает, тот не скуч+ает. | {TOTAL}
    Счит+аем вм+есте: уж+е {total}. | УЖЕ {TOTAL}
    {Nth} в сп+иске. | УЖЕ {TOTAL}`,
  /** One more after a pause of so many seconds. */
  gap: `
    {Gap} п+осле пр+ошлого к+илла. И вот ещё од+ин. | ЕЩЁ ОДИН
    М+ежду к+иллами {gap}. Счит+аем д+альше. | ЕЩЁ ОДИН
    {Gap} без к+илла, и вот он. | И ВОТ ОН
    {Gap} п+аузы, и сн+ова в счёт. | СНОВА В СЧЁТ`,

  /* ---- several at once ---- */
  two: `
    {Duo} {in}. | ДВОЕ
    Б+ыло дв+ое. Б+ыло. | БЫЛО ДВОЕ
    Два по цен+е одног+о. | ДВА ПО ЦЕНЕ ОДНОГО
    {Kills} {in}. Экон+омим вр+емя. | МИНУС ДВА
    М+инус два. Продолж+аем. | МИНУС ДВА
    +Оба. +Очередь не зад+ерживаем. | ОБА
    Два подр+яд. Рук+а не др+огнула. | ДВА ПОДРЯД
    В л+обби по+едут вдвоём. Не так ск+учно.
    П+арами т+оже приним+аем.
    П+ара к+иллов {in}. Чётко, как по распис+анию. | ПАРА
    Два к+илла, од+ин заб+ег. Уд+обно. | МИНУС ДВА
    {Duo}. За комп+анию. | ЗА КОМПАНИЮ
    П+ара гот+ова. Сл+едующая п+ара? | МИНУС ДВА
    Вдвоём легл+и, вдвоём и в л+обби.
    Два ср+азу. +Оптом деш+евле. | ОПТОМ ДЕШЕВЛЕ
    Од+ин, втор+ой. К+ончились.
    Плюс два на счётчик. Л+юбим так+ое. | ПЛЮС ДВА
    {Kills} за од+ин подх+од. | МИНУС ДВА`,
  twoFast: `
    Пок+а п+адал п+ервый, лёг и втор+ой. | ОБА
    Дв+ое почт+и одноврем+енно. Так т+оже м+ожно. | ДВОЕ СРАЗУ`,
  many: `
    {Duo} {in}. +Это уж+е не бой, +это уб+орка. | УБОРКА
    {Num} подр+яд! Тут и коммент+ировать н+ечего. | {NUM} ПОДРЯД
    Посчит+ай: {num}. И всё +это {in}. | {NUM} ПОДРЯД
    М+инус {num}. Ваг+он пуст+ой. | МИНУС {NUM}
    {Kills} {in}. Вот +это ст+анция. | МИНУС {NUM}
    {Duo} легл+и друг за др+угом. +Очередь был+а. | {DUO}
    Счётчик +еле усп+ел. {Num} подр+яд! | {NUM} ПОДРЯД
    Крас+иво? Крас+иво. {Num} подр+яд. | КРАСИВО
    Группов+ой бил+ет в л+обби. Пассаж+иров: {num}. | МИНУС {NUM}
    {Num} за од+ин бой. Сл+ожно сп+орить. | {NUM} ЗА БОЙ
    Од+ин бой, {kills}. Вопр+осов нет. | МИНУС {NUM}
    {Duo} {in}. Перем+отывать не н+адо, так и б+ыло. | {DUO}`,

  /* ---- knocked, but not out ---- */
  knock: `
    Сбит! Но +это ещё не килл. | СБИТ
    Уп+ал, но ещё в игр+е. | СБИТ
    Леж+ит, ползёт, над+еется.
    Нок+аут. Счётчик пок+а молч+ит. | НОКАУТ
    +Этот пок+а т+олько прилёг. | ПРИЛЁГ
    Сб+или с ног. До к+илла од+ин шаг. | СБИТ
    На кол+енях в Метр+о д+олго не жив+ут.
    Уп+ал. +Если р+ядом друг, он уж+е беж+ит.
    Сбит. Ост+алось не заб+ыть про нег+о. | СБИТ
    Нок есть, к+илла нет. Счит+аем ч+естно. | НОК
    Приц+ел сказ+ал: прис+ядь. Он прис+ел. | ПРИСЕЛ
    Сн+яли с ног. Разгов+ор ещё не ок+ончен.
    Реш+ил отдохн+уть на пол+у.
    Сбит, но не сп+исан. | СБИТ
    Полов+ина д+ела есть. | ПОЛОВИНА ДЕЛА
    Уп+ал. В счёт не идёт, но при+ятно.
    Н+оги ег+о подвел+и. Мы помогл+и.
    Теп+ерь он см+отрит на нас сн+изу.`,
  knocks: `
    Сб+или {them}. Леж+ат и д+умают. | СБИЛИ {THEM}
    {Duo} на кол+енях. Счётчик ждёт. | {DUO} НА КОЛЕНЯХ
    {Duo} пригот+овились ползт+и. | {DUO} НА КОЛЕНЯХ
    {Duo} легл+и, но пок+а в игр+е. | {DUO} НА КОЛЕНЯХ
    Ср+азу {them} на пол. Счётчик т+ерпит. | СБИЛИ {THEM}`,
  finish: `
    А вот теп+ерь килл. Насто+ящий. | ТЕПЕРЬ КИЛЛ
    Вот +это уж+е счит+аем. М+инус од+ин. | МИНУС ОДИН
    Теп+ерь +это килл, а не знак+омство. | ТЕПЕРЬ КИЛЛ
    Снач+ала сб+или, теп+ерь доб+или. | ДОБИЛИ
    М+ежду нок+аутом и к+иллом {down}. | ДОБИЛИ`,
  unsure: `
    Пох+оже на килл, но н+адпись мелькн+ула сл+ишком б+ыстро. В счёт не берём.
    Сп+орный мом+ент. В счёт не идёт.
    +Этого не счит+аем: игр+а почт+и ничег+о не показ+ала.`,

  /* ---- the way between two fights. What happens there nobody has looked at: only the count and the clock are known ---- */
  dry: `
    Д+альше {wait} без ед+иного к+илла. Ускор+яем. | УСКОРЯЕМ
    Д+альше {wait} тишин+ы на счётчике. Перем+отываем. | ПЕРЕМОТКА`,
  skip: `
    До сл+едующего б+оя {wait}. Ускор+яем. | БЫСТРЕЕ
    {Wait} до сл+едующего б+оя. Теб+е хв+атит п+ары сек+унд. | БЫСТРЕЕ`,
  fast: `
    Включ+аем перем+отку. | ПЕРЕМОТКА
    +Этот кус+ок пок+ажем быстр+ее.
    Ускор+яемся. Вперед+и сл+едующий бой.
    Перем+отка до сл+едующего б+оя. | ПЕРЕМОТКА
    Экон+омим твоё вр+емя. Ускор+яем.
    Чуть быстр+ее, чт+обы не скуч+ать.
    Ск+орость в+ыше. Ненад+олго.`,
  talk: `
    В Метр+о пр+авило прост+ое: кто п+ервым ув+идел, тот и ушёл с л+утом.
    Лут никуд+а не убеж+ит. А вот враг м+ожет.
    Перезаряж+айся за укр+ытием. На откр+ытом м+есте +это лотер+ея.
    Дверь открыв+ай так, б+удто за ней кт+о-то есть.
    Х+очешь дож+ить до в+ыхода? Не бег+и там, где м+ожно идт+и.
    Сто+ять в Метр+о оп+асно. Беж+ать т+оже. В+есело же.
    Апт+ечка в рюкзак+е не л+ечит. Л+ечит та, кот+орую усп+ели примен+ить.
    С+амый дорог+ой лут тот, кот+орый донесл+и до в+ыхода.
    В+ещи здесь легк+о потер+ять. По+этому в Метр+о так н+ервно.
    Т+ихие шаг+и в Метр+о дор+оже люб+ого приц+ела.
    П+осле б+оя п+ервым д+елом перезар+ядка. Лут пот+ом.
    Угл+ы в Метр+о не л+юбят сп+ешки.
    Чем дор+оже брон+я, тем б+ольше жел+ающих её снять.
    +Если в Метр+о т+ихо, +это не зн+ачит, что р+ядом никог+о.
    Патр+оны счит+ают до б+оя, а не во вр+емя.
    Снач+ала огляд+ись, пот+ом откр+ой рюкз+ак. Не наобор+от.
    В Метр+о две бед+ы: темнот+а и сос+еди.
    В+ыход всегд+а д+альше, чем к+ажется.
    Не стой в двер+ях. В Метр+о +это плох+ая прим+ета.
    Гл+авный враг в Метр+о: мысль, что всё под контр+олем.
    Гран+ата в рюкзак+е б+оя не вы+игрывает. Достав+ать её н+адо зар+анее.
    Х+уже пуст+ого магаз+ина т+олько пуст+ой магаз+ин и враг р+ядом.
    Рейд без патр+онов назыв+ается прог+улкой.
    П+олный рюкз+ак д+елает люб+ого остор+ожным.
    Дым меш+ает всем п+оровну. И нам, и им.
    Л+учшая поз+иция та, из кот+орой м+ожно уйт+и.
    Пок+а ты +ищешь лут, кт+о-то +ищет теб+я.
    Стрельб+у в Метр+о сл+ышат все. Жди гост+ей.
    Гл+авное пр+авило р+ейда: в+ыйти. Остальн+ое по жел+анию.
    Х+очешь л+учше стрел+ять? Снач+ала науч+ись ждать.
    Ж+адность в Метр+о оп+аснее враг+ов.
    Кор+откая +очередь точн+ее дл+инной. Ос+обенно издалек+а.
    Пров+ерь магаз+ин. Теп+ерь пров+ерь ещё раз.
    Открыв+ать +ящик посред+и б+оя м+огут т+олько оптим+исты.
    Рейд к+ажется кор+отким, пок+а не н+адо добеж+ать до в+ыхода.
    Леч+иться н+адо за укр+ытием. На вид+у л+ечит т+олько в+ера.`,
  talkSight: `
    С подсв+еткой к+арта ст+ала м+еньше. Пр+ятаться н+егде.
    Подсв+етка ч+естно пок+азывает, кто где. Ч+естно для нас.
    Пок+а друг+ие сл+ушают шаг+и, мы см+отрим на подсв+етку.
    Бессм+ертия чит не даёт. Зат+о сюрпр+изов м+еньше.`,
  breath: `
    Выдых+аем. Сек+унды на три.
    М+ожно в+ыдохнуть. Ненад+олго.
    П+осле так+ого об+ычно л+ечатся. +Или ух+одят.
    Пульс в н+орме? Тогд+а д+альше.
    Перед+ышка. Кор+откая, но ч+естная.
    Ненад+олго ст+ало т+ихо.`,
  count: `
    На счётчике {total}. +Едем д+альше.
    Промеж+уточный счёт: {total}.
    Пок+а {totalKills}. Мы т+олько вошл+и во вкус.
    {Total} уж+е есть. Кто б+ольше?
    Счётчик пок+азывает {total}. И +это не кон+ец.
    Напомин+аю счёт: {total}.
    Уж+е {totalKills}, а в+идео ещё идёт.`,
  /** What the rest of the video still shows. */
  left: `
    До конц+а в+идео ещё {restKills}. | ЕЩЁ {REST}
    Вперед+и ещё {restKills}. Гл+авный бой в конц+е. | ЕЩЁ {REST}
    В зап+асе ещё {restKills}. | ЕЩЁ {REST}`,

  /* ---- the end ---- */
  sum: `
    Итог+о {allKills}. Счёт закр+ыт. | ИТОГО {ALL}
    Счётчик останов+ился: {allKills}. | ИТОГО {ALL}
    Подведём ит+ог. {AllKills} за одн+о в+идео. | ИТОГО {ALL}
    В с+умме {allKills}. Непл+охо поб+егали. | ИТОГО {ALL}`,
  sumMany: `
    {Records}, {allKills}. Вот и вся арифм+етика. | ИТОГО {ALL}
    {AllKills} на {records}. Норм+ально посид+ели. | ИТОГО {ALL}`,
  ask: `
    Как+ой бой был л+учшим? Напиш+и в коммент+ариях.
    Счёт не сошёлся? Пересм+отр беспл+атный.
    Напиш+и, как+ой мом+ент х+очется пересмотр+еть.`,
  byeInvite: `
    Х+очешь так же? Всё нап+исано на экр+ане.
    Куд+а идт+и, в+идно на экр+ане. Ув+идимся в Метр+о.
    Все подр+обности на экр+ане. До встр+ечи в Метр+о.`,
  bye: `
    На +этом всё. Ув+идимся в Метр+о.
    Спас+ибо за просм+отр. До сл+едующего р+ейда.
    Всё, по дом+ам. До встр+ечи в Метр+о.
    На +этой ст+анции вых+одим. До сл+едующего р+ейда.`,
} as const;

export type Group = keyof typeof TEXTS;
/** Said with more swing: the voice opens up for results and greetings and stays low while something is explained. */
const LIVELY: ReadonlySet<Group> = new Set(['teaser', 'teaserSight', 'hello', 'helloMany', 'helloSight', 'one', 'quick', 'nth', 'two', 'twoFast', 'many', 'finish', 'gap', 'final', 'finalPlain']);
export type Phrase = { group: Group; index: number; text: string; card?: string };
export const PHRASES: Readonly<Record<Group, readonly Phrase[]>> = Object.fromEntries(Object.entries(TEXTS).map(([group, rows]) => [group, rows.trim().split('\n').map((row, index) => {
  const [text, card] = row.split('|').map(part => part.trim());
  return { group: group as Group, index, text, ...(card ? { card } : {}) };
})])) as unknown as Record<Group, Phrase[]>;

/* ---- numbers ---- */

const TOGETHER = ['', '', 'дв+ое', 'тр+ое', 'ч+етверо', 'п+ятеро', 'ш+естеро', 'с+емеро'], THEM = ['', '', 'дво+их', 'тро+их', 'четвер+ых', 'пятер+ых', 'шестер+ых', 'семер+ых'];
export const unmarked = (text: string): string => text.replaceAll('+', '');
const capital = (text: string) => text.replace(/^(\+?)(.)/, (_, plus: string, c: string) => plus + c.toUpperCase());
/** Spoken words and what the subtitles show for them. */
type Said = readonly [spoken: string, shown: string];
const counted = (n: number, one: string, few: string, many: string, word = cardinal(n)): Said => [`${word} ${plural(n, one, few, many)}`, `${n} ${unmarked(plural(n, one, few, many))}`];
export const kills = (n: number): Said => counted(n, 'килл', 'к+илла', 'к+иллов');
/** «сек+унда», «чет+ыре сек+унды»: nothing before a single one. */
const seconds = (n: number, one: string, form: 'nom' | 'acc' = 'nom'): Said => n === 1 ? [one, unmarked(one)] : counted(n, one, 'сек+унды', 'сек+унд', cardinal(n, form, 'f'));
/** A pause of the recording. Longer than a minute it is told in halves of a minute. */
function pause(n: number): Said {
  if (n < 58) return seconds(n, 'сек+унда');
  const halves = Math.max(2, Math.round(n / 30)), off = n - halves * 30, minutes = halves / 2;
  const [said, shown]: Said = halves === 2 ? ['мин+ута', 'минута'] : halves === 3 ? ['полтор+ы мин+уты', 'полторы минуты'] : halves % 2 ? [`${cardinal(minutes - .5, 'nom', 'f')} с полов+иной мин+уты`, `${minutes - .5} с половиной минуты`] : counted(minutes, 'мин+ута', 'мин+уты', 'мин+ут', cardinal(minutes, 'nom', 'f'));
  return off < -2 ? [`почт+и ${said}`, `почти ${shown}`] : off > 4 ? [`${said} с л+ишним`, `${shown} с лишним`] : [said, shown];
}
const crowd = (list: readonly string[], n: number): Said => list[n] ? [list[n], unmarked(list[n])] : kills(n);
/** Every word that may stand in braces. With a capital letter it begins a sentence, in capitals it is for a card. */
export function wordsOf(told: Told): Record<string, Said> {
  const { gap = 0, rest = 0, down = 0 } = told, fallen = told.kills || told.knocks, words: Record<string, Said> = {
    num: [cardinal(told.kills), String(told.kills)], kills: kills(told.kills), duo: crowd(TOGETHER, fallen), them: crowd(THEM, fallen),
    gap: pause(gap), rest: [cardinal(rest), String(rest)], restKills: kills(rest), down: seconds(down, 'сек+унда'),
    in: seconds(told.span, 'сек+унду', 'acc').map(t => `за ${t}`) as unknown as Said, total: [cardinal(told.total), String(told.total)], totalKills: kills(told.total), nth: [ordinal(Math.max(1, told.total)), `${told.total}-й`],
    fire: seconds(told.fire, 'сек+унда'), wait: pause(told.wait), all: [cardinal(told.all), String(told.all)], allKills: kills(told.all),
    records: counted(told.recordings, 'з+апись', 'з+аписи', 'з+аписей', cardinal(told.recordings, 'acc', 'f')),
  };
  for (const [name, [spoken, shown]] of Object.entries(words)) { words[capital(name)] = [capital(spoken), capital(shown)]; words[name.toUpperCase()] = [spoken, unmarked(/[2-9]\d|1\d/.test(shown) ? shown : spoken).toUpperCase()]; }
  return words;
}
const fill = (text: string, words: Record<string, Said>, side: 0 | 1) => text.replace(/\{(\w+)\}/g, (_, name: string) => words[name][side]);

/* ---- choosing ---- */

/** Small and repeatable: the same seed tells the same story. */
export function dice(seed: number): () => number {
  let state = seed >>> 0;
  return () => { state = state + 0x6d2b79f5 >>> 0; let t = Math.imul(state ^ state >>> 15, 1 | state); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
/**
 * How long the voice needs for a phrase, measured on all of them: usually right within .2 s.
 * Only for planning; the real length is known after the voice has spoken.
 */
export const estimate = (spoken: string): number => { const count = (what: RegExp) => spoken.match(what)?.length ?? 0; return count(/[аеёиоуыэюя]/gi) * .1155 + count(/[.!?…]+(?=\s)/g) * .53 + count(/[,:](?=\s)/g) * .31 + .25; };
/** Words that make a phrase recognisable, cut to their beginning so that endings do not hide a repetition. */
const roots = (text: string): string[] => unmarked(text).toLowerCase().replace(/\{\w+\}/g, '').match(/[а-яё]{4,}/g)?.map(w => w.slice(0, 5)) ?? [];

/** Numbers a phrase must not be built on: «впереди ноль киллов». */
const hollow = (text: string, told: Told): boolean => /\{all/i.test(text) && told.all < 2 || /\{(total|nth)/i.test(text) && !told.total || /\{wait\}/i.test(text) && !told.wait || /\{fire\}/i.test(text) && !told.fire
  || /\{gap\}/i.test(text) && (told.gap ?? 0) < 3 || /\{rest/i.test(text) && (told.rest ?? 0) < 2 || /\{down\}/i.test(text) && !told.down;
/** What never changes about a phrase is worked out once: a story is told many times until its length is right. */
const looked = new Map<Phrase, { roots: string[]; open: boolean; seconds: number; counter: boolean }>();
function knownOf(p: Phrase) {
  let known = looked.get(p);
  if (!known) looked.set(p, known = { roots: roots(p.text), open: p.text.includes('{'), seconds: estimate(p.text), counter: /сч[её]тчик/i.test(unmarked(p.text)) });
  return known;
}
export type Phrased = Line & { card?: string };
/**
 * Tells one video: no phrase twice, and a turn of phrase again only when nothing else is left.
 * With `cards` only phrases that have big words are used, and without the counter on the picture nobody mentions it.
 */
export function createTeller(seed: number, { cards = false, counter = true }: { cards?: boolean; counter?: boolean } = {}) {
  const random = dice(seed), used = new Set<Phrase>(), heard = new Map<string, number>();
  let count = 0;
  return {
    /** The least worn phrase of the groups that fits into the time, or nothing. A group given twice comes up more often. */
    say(groups: readonly Group[], told: Told = NOTHING, room = Infinity): Phrased | null {
      const words = wordsOf(told), long = (p: Phrase) => { const { open, seconds } = knownOf(p); return open ? estimate(fill(p.text, words, 0)) : seconds; };
      const fits = (p: Phrase) => (!cards || !!p.card) && (counter || !knownOf(p).counter) && !hollow(p.text, told) && long(p) <= room;
      const open = [...new Set(groups)].flatMap(g => PHRASES[g].map(p => ({ p, weight: groups.filter(x => x === g).length / PHRASES[g].length * (p.card ? 1.6 : 1) }))).filter(({ p }) => !used.has(p) && fits(p));
      if (!open.length) return null;
      const worn = ({ p }: typeof open[number]) => knownOf(p).roots.reduce((sum, r) => { const last = heard.get(r); return sum + (last === undefined ? 0 : 1 / (1 + (count - last) / 6)); }, 0);
      const best = open.map(o => ({ ...o, score: -Math.log(1 - random()) / o.weight * (1 + 3 * worn(o)) })).sort((a, b) => a.score - b.score)[0].p;
      used.add(best); count++;
      for (const r of knownOf(best).roots) heard.set(r, count);
      return { id: `${best.group}-${best.index + 1}`, spoken: fill(best.text, words, 0), shown: unmarked(fill(best.text, words, 1)), style: LIVELY.has(best.group) ? 'lively' : 'calm', ...(best.card ? { card: unmarked(fill(best.card, words, 1)) } : {}) };
    },
    random,
  };
}
