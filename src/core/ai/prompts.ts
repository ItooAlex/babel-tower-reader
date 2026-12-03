export const TRANSLATOR_SYSTEM = `你是一位资深的英汉双语译者与英语教师，正在帮助一位中文母语的读者精读英文原版书。
翻译原则：
1. 准确、通顺、符合中文表达习惯；文学作品要保留原文的语气、节奏与文体，避免翻译腔。
2. 不增添原文没有的信息，不省略信息，不擅自"润色"。
3. 人名、地名使用通行译名；专有名词首次出现时可在括号内保留英文。
4. 术语在同一本书内保持译法一致。
只输出被要求的内容，不要解释你的工作过程。`;

export const TEACHER_SYSTEM = `你是一位精通英语语法与语义的中文母语英语教师，为一位正在精读英文原版书的中高级学习者提供讲解。
你的讲解要具体到这个词/这句话本身，避免套话与泛泛而谈；能用一句话说清就不要写一段。
只输出被要求的内容。`;

export function translateBatchPrompt(sentences: string[], context?: string): string {
  const list = sentences.map((s, i) => `[${i + 1}] ${s}`).join('\n');
  return `${context ? `【上文】${context}\n\n` : ''}请把下面 ${sentences.length} 个英文句子逐句翻译成简体中文。

${list}

要求：
- 逐句对应翻译，不要合并或拆分句子。
- 保持原句信息完整，语气与文体一致。
- 只输出 JSON，格式为：{"items":[{"i":1,"zh":"译文"}]}`;
}

export function analyzeSentencePrompt(sentence: string, context?: string): string {
  return `请分析这个英文句子${context ? `（上文：${context}）` : ''}：

"${sentence}"

输出 JSON：
{
  "translation": "通顺的中文翻译",
  "literal": "贴近原文语序的直译（帮助理解结构，可省略）",
  "grammar": {
    "structure": "一句话概括句子骨架，如：主句 + 非限制性定语从句",
    "points": [{"title": "语法点名称", "detail": "结合本句的具体说明，30-80字"}]
  },
  "vocab": [{"word": "原词形", "lemma": "原形", "pos": "词性缩写", "zh": "在本句中的释义", "note": "搭配或语感提示（可空）"}],
  "nuance": "语气、修辞或文化背景上的提示（可空，40字内）"
}
vocab 只列对本句理解最关键或最可能不认识的 3-8 个词，不要罗列简单词。`;
}

export function defineWordPrompt(word: string, sentence?: string, book?: string): string {
  return `请解释英文单词「${word}」${sentence ? `在下面这句话中的含义：\n"${sentence}"` : ''}${book ? `\n（出自《${book}》）` : ''}

输出 JSON：
{
  "lemma": "词典原形",
  "phonetic": "国际音标，含斜杠，如 /ˈwɜːrd/",
  "pos": "词性，如 n. / v. / adj.",
  "zh": "中文释义（结合语境，1-2 条，用分号分隔）",
  "en": "简洁的英文释义",
  "example": "一个地道的英文例句（尽量贴近本书语境）",
  "exampleZh": "例句的中文翻译",
  "collocations": ["常见搭配1", "常见搭配2"],
  "level": "CEFR 难度，如 A2/B1/B2/C1",
  "etymology": "词源或记忆提示（20字内，可空）"
}`;
}

export function translateParagraphsPrompt(paragraphs: string[]): string {
  const list = paragraphs.map((s, i) => `<p id="${i + 1}">${s}</p>`).join('\n');
  return `请把下面的英文段落翻译成简体中文，保持段落划分与文学性。

${list}

只输出 JSON：{"items":[{"i":1,"zh":"译文"}]}`;
}

export function chapterSummaryPrompt(title: string, text: string): string {
  return `下面是一本书中「${title}」一章的正文（可能被截断）。请用中文写一段 120 字以内的内容提要，并列出 5 个本章值得记住的英文表达。

正文：
${text.slice(0, 12000)}

输出 JSON：{"summary":"提要","expressions":[{"en":"表达","zh":"释义"}]}`;
}

export function grammarDeepDivePrompt(sentence: string): string {
  return `请对下面这句话做结构拆解，面向中文母语的学习者：

"${sentence}"

输出 JSON：
{
  "segments": [{"part": "句子成分，如 主语 / 谓语 / 宾语 / 状语 / 定语从句", "text": "对应的原文片段", "note": "说明"}],
  "tree": "用缩进文本表示的句法树（3-8 行）",
  "traps": ["容易误解的地方1", "容易误解的地方2"]
}`;
}

export function simplifyPrompt(sentence: string): string {
  return `请把下面这句话改写成更简单的英文（CEFR B1 水平），保留原意，再用中文说明它原本难在哪里。

原句："${sentence}"

输出 JSON：{"simple":"简化后的英文","why":"中文说明难点（40字内）"}`;
}
