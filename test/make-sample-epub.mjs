// 生成测试用 EPUB（自有英文文本，无版权问题）
import JSZip from 'jszip';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

const chapter1 = `
<p>The train pulled out of the city at dusk, and Eleanor watched the lights thin into a string of yellow beads along the river. She had taken this journey only once before, as a child, and remembered nothing of it except the smell of coal smoke and the way her father had folded his coat beneath her head so she could sleep.</p>
<p>Now the coat was her own, grey wool, worn thin at the elbows, and there was no one to fold it for her. She set her bag on the seat beside her and took out the letter again, though she had read it so many times that the creases had gone soft as cloth.</p>
<p><em>Come if you can,</em> her aunt had written. <em>The house is larger than I need and quieter than I like. Bring nothing you would not carry up the hill yourself.</em></p>
<p>It was, Eleanor thought, a very old-fashioned way of asking for company, and a very exact one. Her aunt had never in her life asked for anything without first making it possible to refuse.</p>
<blockquote>“The house is larger than I need and quieter than I like.” She said the words aloud, softly, to see how they tasted. They tasted of dust and apples and long afternoons.</blockquote>
<p>Beyond the window the fields had gone the colour of tea. A man two rows ahead was eating an orange with great care, peeling it in one unbroken ribbon, and the smell of it drifted back through the carriage and made her hungry for something she could not name.</p>
<p>She had spent seven years in the city, and if anyone had asked her what she had built there she would have said: a life. But the life had turned out to be mostly a room, and the room mostly a desk, and the desk mostly letters she had not answered. It is easy to mistake a habit for a home. It takes a journey to find out which one you have.</p>
<p>The conductor came through, punching tickets with a sound like small teeth. Eleanor gave him hers and asked how long until the stop.</p>
<p>“Forty minutes,” he said. “You'll want the left side. There's a bridge, and after the bridge the hill.”</p>
<p>She moved to the left side and waited for the bridge as though it had been promised to her personally. When it came it was nothing much—iron and rust and a river gone silver with evening—but she felt her heart lift anyway, the way a kite lifts when the wind finally finds it.</p>
<p>After the bridge the road began to climb, and the houses grew older and further apart, and the hedges taller. Somewhere among them was a house with a green door and a garden that had been let go wild on purpose, and an aunt who had written four sentences and meant all of them.</p>
<p>Eleanor closed her eyes and let the train carry her the rest of the way, and did not open them until the wheels stopped and the doors opened and the cold clean smell of the country came in like a guest who does not bother to knock.</p>
`;

const chapter2 = `
<p>The house was exactly as she remembered and nothing like it. The green door had been repainted, but the brass knocker was the same brass lion with its mouth worn smooth by a hundred years of hands. The garden had gone further into its wildness than she had imagined possible, and seemed pleased about it.</p>
<p>Her aunt met her in the hall with a lamp in one hand and no shoes on. “You're taller,” she said, as though this were a mild accusation. “And thinner. Come in before the cold gets ideas.”</p>
<p>The hall smelled of wax and woodsmoke and something baking. There were books everywhere—on the stairs, on the windowsill, in stacks on the floor beside the door, each stack with a cup or a stone or a pair of spectacles resting on top of it as though to keep the whole arrangement from floating away.</p>
<p>“You may have the room at the back,” her aunt said, leading the way. “It faces the orchard. In the morning the light comes in sideways and makes the ceiling look like water. You'll see.”</p>
<p>The room was small and warm and had a bed with three blankets, a chair with a book already on it, and a window that looked out into darkness that was not quite darkness. Eleanor set down her bag and felt, for the first time in years, that she had arrived somewhere instead of simply stopped moving.</p>
<p>They ate supper in the kitchen, at a table scarred with the rings of a thousand cups. Her aunt asked no questions about the city, which was itself a kind of question, and Eleanor found that she wanted to answer anyway.</p>
<p>“I lost my position in the spring,” she said. “I thought I would find another. I have been thinking so for eight months.”</p>
<p>Her aunt nodded, unsurprised, and passed the bread. “Thinking is a slow way to find things,” she said. “But it's tidier than the alternatives.”</p>
<p>Later, washing the plates, Eleanor asked whether it was lonely, living out here.</p>
<p>Her aunt considered this for long enough that the question seemed to grow larger and then smaller again. “I have the orchard,” she said at last, “and the orchard has the bees, and the bees have their opinions. Loneliness is mostly a failure of attention, I find.”</p>
<p>Eleanor laughed, and the laugh surprised her by being real.</p>
<p>That night she lay under three blankets and listened to the house settle around her, board by board, like an old animal arranging itself for sleep. The ceiling did not yet look like water. But the window was open a hand's width, and the cold air smelled of apples, and somewhere out in the dark the orchard was doing whatever orchards do at night.</p>
<p>She slept without dreaming, and woke before the light, and lay still, listening to a bird she could not name repeat the same four notes with enormous patience, as though it had all the time in the world and intended to spend it well.</p>
`;

const chapter3 = `
<p>By the end of the first week Eleanor had learned the geography of the house: which stair complained, which door needed lifting, which window would not close and which would not open. She had learned that her aunt rose at five and was pleasant until seven, and that after seven she became interesting.</p>
<p>She had also learned that the orchard was larger than it looked from the road. It ran back and down the hill in long rows of old trees, some of them split and hollow and still bearing fruit out of sheer habit. There was a shed at the bottom with a slate roof and a window that had been mended with a piece of tin.</p>
<p>“That was your uncle's,” her aunt said, when Eleanor asked. “He built it to get away from me. I used to take him tea at four so he couldn't claim he'd escaped entirely.”</p>
<p>“Did he mind?”</p>
<p>“He complained every day for thirty years,” her aunt said. “It was the happiest he ever was.”</p>
<p>Eleanor began to go down to the shed in the afternoons, taking a chair and a book and, when the mood took her, a pencil. The first thing she wrote was a letter to a friend in the city, and it took her two hours and was three sentences long. The second thing she wrote was longer and had no addressee at all.</p>
<p>It was not, she told herself, a book. It was only a description of a bridge seen from a train, and a man peeling an orange, and a hall full of books with stones on top of them. But the descriptions began to lean against one another, and to hold one another up, and after a while they were less like a heap of stones and more like a wall.</p>
<p>Her aunt read none of it. She asked, once, whether Eleanor was writing, and when Eleanor said she supposed she was, her aunt said “Good,” and went back to her mending as though the matter were now settled and could be filed away.</p>
<p>The apples came in at the end of September. They picked for four days, the two of them, and Eleanor's hands learned the twist and lift that takes an apple from a branch without bruising it. The bees were drunk and quarrelsome. The light came in sideways through the leaves and lay across the grass in long bars, and it was, she thought, exactly as her aunt had promised: like water.</p>
<p>On the last evening they sat on the step of the shed with tea, and the hill went blue, and the first star came out over the ridge as though it had been waiting for permission.</p>
<p>“I'll have to go back,” Eleanor said. “Not tomorrow. But eventually.”</p>
<p>Her aunt nodded. “You'll come back here first,” she said. It was not a question, and it was not quite an order. It was the sound of a door being left unlocked.</p>
<p>Eleanor thought about the letter that had brought her, four sentences and all of them meant. <em>Bring nothing you would not carry up the hill yourself.</em> She had carried a bag and a grey coat and eight months of thinking. It had been, she decided, the correct luggage.</p>
`;

const css = `body{font-family:Georgia,serif;line-height:1.6;margin:5%}h2{font-size:1.4em;margin:1.2em 0 .6em}p{margin:0 0 .9em;text-indent:0}blockquote{margin:1em 1.2em;font-style:italic}`;

const ch = (title, body) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head><title>${title}</title><link rel="stylesheet" href="style.css"/></head>
<body><h2>${title}</h2>${body}</body></html>`;

const nav = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en">
<head><title>Contents</title></head>
<body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol>
<li><a href="ch1.xhtml">The Bridge and the Hill</a></li>
<li><a href="ch2.xhtml">A House with a Green Door</a></li>
<li><a href="ch3.xhtml">What the Orchard Knows</a></li>
</ol></nav></body></html>`;

const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">urn:uuid:babel-test-0001</dc:identifier>
<dc:title>The Bridge and the Hill</dc:title>
<dc:creator>Anonymous Test Author</dc:creator>
<dc:language>en</dc:language>
<dc:publisher>Babel Reader Test</dc:publisher>
<meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="css" href="style.css" media-type="text/css"/>
<item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
<item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
<item id="ch3" href="ch3.xhtml" media-type="application/xhtml+xml"/>
</manifest>
<spine><itemref idref="ch1"/><itemref idref="ch2"/><itemref idref="ch3"/></spine>
</package>`;

const container = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`;

const zip = new JSZip();
zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
zip.file('META-INF/container.xml', container);
zip.file('OEBPS/content.opf', opf);
zip.file('OEBPS/nav.xhtml', nav);
zip.file('OEBPS/style.css', css);
zip.file('OEBPS/ch1.xhtml', ch('The Bridge and the Hill', chapter1));
zip.file('OEBPS/ch2.xhtml', ch('A House with a Green Door', chapter2));
zip.file('OEBPS/ch3.xhtml', ch('What the Orchard Knows', chapter3));

const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
mkdirSync(resolve(here, 'fixtures'), { recursive: true });
const out = resolve(here, 'fixtures/sample.epub');
writeFileSync(out, buf);
console.log('wrote', out, buf.length, 'bytes');
