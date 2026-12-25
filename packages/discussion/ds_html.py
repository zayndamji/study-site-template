"""A small element tree over an HTML string that remembers source positions, so build hooks can edit
the author's markup in place (splice replacements) without re-serialising the whole page."""
import html as _html
from html.parser import HTMLParser

VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
_CLOSES_P = {'address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'figure', 'footer', 'h1', 'h2',
             'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul'}


class Node:
    def __init__(self, tag, attrs, start, open_end, parent):
        self.tag, self.attrs, self.parent = tag, dict(attrs), parent
        self.start, self.open_end = start, open_end      # the start tag is src[start:open_end]
        self.close_start = self.end = open_end           # the element is src[start:end]
        self.children = []
        self.classes = (self.attrs.get('class') or '').split()

    def has(self, cls):
        return cls in self.classes

    def walk(self):
        for c in self.children:
            yield c
            yield from c.walk()

    def inside(self, cls):
        n = self.parent
        while n is not None:
            if cls in n.classes:
                return True
            n = n.parent
        return False

    def inner(self, src):
        return src[self.open_end:self.close_start]

    def outer(self, src):
        return src[self.start:self.end]


class _Tree(HTMLParser):
    def __init__(self, src):
        super().__init__(convert_charrefs=False)
        self.src = src
        self.lines = [0]
        for i, ch in enumerate(src):
            if ch == '\n':
                self.lines.append(i + 1)
        self.root = Node('#root', [], 0, 0, None)
        self.stack = [self.root]
        self.comments = []          # (start, end, text)

    def _pos(self):
        line, col = self.getpos()
        return self.lines[line - 1] + col

    def _close(self, node, close_start, end):
        node.close_start, node.end = close_start, end

    def handle_starttag(self, tag, attrs):
        start = self._pos()
        top = self.stack[-1]
        if (top.tag == 'p' and tag in _CLOSES_P) or (top.tag == tag and tag in ('li', 'tr', 'td', 'th')):
            self._close(self.stack.pop(), start, start)
        node = Node(tag, [(k, v if v is not None else '') for k, v in attrs], start,
                    start + len(self.get_starttag_text()), self.stack[-1])
        self.stack[-1].children.append(node)
        if tag not in VOID and not self.get_starttag_text().endswith('/>'):
            self.stack.append(node)

    def handle_endtag(self, tag):
        start = self._pos()
        gt = self.src.find('>', start)
        end = len(self.src) if gt < 0 else gt + 1
        if not any(n.tag == tag for n in self.stack[1:]):
            return
        while self.stack[-1].tag != tag:
            self._close(self.stack.pop(), start, start)
        self._close(self.stack.pop(), start, end)

    def handle_comment(self, data):
        start = self._pos()
        self.comments.append((start, start + len(data) + 7, data))


def parse(src):
    p = _Tree(src)
    p.feed(src)
    p.close()
    while len(p.stack) > 1:
        p._close(p.stack.pop(), len(src), len(src))
    return p.root, p.comments


def apply(src, edits):
    """Apply non-overlapping (start, end, text) edits; insertions at one point keep their list order."""
    out, pos = [], 0
    for start, end, text in sorted(edits, key=lambda e: (e[0], e[1])):
        out.append(src[pos:start])
        out.append(text)
        pos = max(pos, end)
    out.append(src[pos:])
    return ''.join(out)


def start_tag(tag, attrs):
    return '<' + tag + ''.join(f' {k}="{_html.escape(str(v), quote=True)}"' for k, v in attrs.items()) + '>'


def text_of(fragment):
    """Plain text of an HTML fragment (tags dropped, entities decoded, spaces collapsed)."""
    class T(HTMLParser):
        def __init__(self):
            super().__init__(convert_charrefs=True)
            self.bits = []

        def handle_data(self, data):
            self.bits.append(data)
    t = T()
    t.feed(fragment)
    t.close()
    return ' '.join(''.join(t.bits).split())
