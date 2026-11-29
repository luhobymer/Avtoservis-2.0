const { __test__ } = require('./controllers/ocrController');
const a = `У замовлення \\ Найменування Коментар Ціна Кількість Сума
KAMOKA JQ1019 450 2 900
Стійка стабілізатора передня
MANN-FILTER HU 816 X 320 2 640
Фільтр масляний
A.B.S. 37939 1230 1 1230
Циліндр гальмівний задній
РАЗОМ`;
const b = `У замовлення \\ Найменування Коментар Ціна Кількість Сума
MERCEDES-BENZ A 000 423 24 12
Колодки гальмівні задні
1450 1 1450
VAG 06H 905 110 G
Котушка запалювання
980 4 3920
РАЗОМ`;
console.log('CASEA');
console.log(JSON.stringify(__test__.parseOcrText(a, null), null, 2));
console.log('CASEB');
console.log(JSON.stringify(__test__.parseOcrText(b, null), null, 2));
