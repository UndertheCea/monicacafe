package twfmt

import (
	"regexp"
	"strconv"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

// ContainsContactInfo reports whether s looks like it carries personal contact
// details or a way off the platform (#225): a Taiwan mobile or landline
// number, an email address, a URL or bare domain, or a LINE / Instagram /
// Facebook handle. Sellers and buyers meet on the site; comments and
// descriptions can't be used to move a sale elsewhere.
//
// Full-width letters, digits and punctuation (０９１２, ＬＩＮＥ, ＠, ．) count
// like their ASCII forms, and separators inside numbers (spaces, dashes, dots,
// brackets) are ignored. Ordinary coffee text must not trip it: altitudes
// ("1,900–2,200 m"), prices ("NT$450"), weights, harvest years ("2024/25"),
// variety names ("SL28", "Geisha 1931") and decimals are all fine.
func ContainsContactInfo(s string) bool {
	s = normalise(s)
	if emailRe.MatchString(s) || urlRe.MatchString(s) || hasDomain(s) ||
		spacedDomainRe.MatchString(s) || hasPhoneNumber(s) || hasSocialHandle(s) {
		return true
	}
	// Phone numbers written in Chinese numerals ("零九一二 三四五 六七八").
	// Only checked on the digit form so "三重 處理" or "一號豆" stay clear.
	if d := numeralsToDigits(s); d != s && hasPhoneNumber(d) {
		return true
	}
	return false
}

// isBlankLooking reports letters that render as nothing: Hangul fillers, the Braille
// blank and the Khmer inherent vowels. Text made of them looks empty.
func isBlankLooking(r rune) bool {
	switch r {
	case 0x115F, 0x1160, 0x3164, 0xFFA0, 0x2800, 0x17B4, 0x17B5:
		return true
	}
	return false
}

// HasBlankLookingRune reports whether s contains a letter that renders blank
// (U+3164, U+2800 and friends). Callers refuse such text in names and comments.
func HasBlankLookingRune(s string) bool {
	for _, r := range s {
		if isBlankLooking(r) {
			return true
		}
	}
	return false
}

var obfuscatedDotRe = regexp.MustCompile(`\s*[\[\(\{<]\s*(?:\.|dot|點)\s*[\]\)\}>]\s*|\s+dot\s+`)
var obfuscatedAtRe = regexp.MustCompile(`\s*[\[\(\{<]\s*at\s*[\]\)\}>]\s*|\s*小老鼠\s*`)

// normalise prepares text for matching: NFKC (full-width forms, circled and
// other compatibility digits), lower case, invisible and blank characters
// dropped (format characters and combining marks too), Unicode spaces and line
// separators as ' ' and '\n', 。 as a dot, and the usual obfuscations of "." and "@" undone.
func normalise(s string) string {
	s = norm.NFKC.String(s)
	var b strings.Builder
	b.Grow(len(s))
	rs := []rune(s)
	for i, r := range rs {
		switch {
		case r == 0x3000 || unicode.Is(unicode.Zs, r):
			// Every space separator (U+1680 Ogham too) is a space; Go's \s
			// knows only ASCII ones (#981).
			r = ' '
		case unicode.In(r, unicode.Zl, unicode.Zp):
			// U+2028 / U+2029 split lines like \n does (#981).
			r = '\n'
		case r == 0x3002 && sentenceStartsAt(rs, i+1):
			// "filter。Top 10": a capitalised word ends a sentence, it isn't a TLD (#438).
			r = ' '
		case r == 0x3002: // 。 as in "foo。com"
			r = '.'
		case r == '.' && sentenceGoesOnAfter(rs, i+1):
			// "sweet. Net weight 200 g": a full stop, a space and a capitalised
			// word the sentence goes on after ends a sentence; it isn't a spaced
			// "foo . net" (#990).
			r = ' '
		case unicode.In(r, unicode.Cf, unicode.Mn, unicode.Me) || isBlankLooking(r):
			// Format characters and combining marks (U+034F, variation
			// selectors) display as nothing between two digits (#935).
			continue
		}
		b.WriteRune(unicode.ToLower(r))
	}
	s = b.String()
	s = obfuscatedDotRe.ReplaceAllString(s, ".")
	s = obfuscatedAtRe.ReplaceAllString(s, "@")
	return s
}

// sentenceStartsAt reports a capitalised Latin word at rs[i]: an upper-case
// letter followed by a lower-case one ("Top", "Co-ferment"). An all-caps
// "COM" isn't one, so "foo。COM" still reads as a domain.
func sentenceStartsAt(rs []rune, i int) bool {
	return i+1 < len(rs) && rs[i] >= 'A' && rs[i] <= 'Z' && rs[i+1] >= 'a' && rs[i+1] <= 'z'
}

// sentenceGoesOnAfter reports white space at rs[i], then a capitalised word
// (sentenceStartsAt) followed by a space and another letter: "· Net weight".
// A lone "mybeans. Com" or "mybeans . com" stays a spaced domain.
func sentenceGoesOnAfter(rs []rune, i int) bool {
	j := i
	for j < len(rs) && unicode.IsSpace(rs[j]) {
		j++
	}
	if j == i || !sentenceStartsAt(rs, j) {
		return false
	}
	for j < len(rs) && unicode.IsLetter(rs[j]) {
		j++
	}
	k := j
	for k < len(rs) && unicode.IsSpace(rs[k]) {
		k++
	}
	return k > j && k < len(rs) && unicode.IsLetter(rs[k])
}

var numeralDigits = map[rune]rune{
	'零': '0', '〇': '0', '一': '1', '二': '2', '三': '3', '四': '4',
	'五': '5', '六': '6', '七': '7', '八': '8', '九': '9',
}

// numeralsToDigits maps the Chinese numerals 零〇一二三四五六七八九 to digits.
func numeralsToDigits(s string) string {
	return strings.Map(func(r rune) rune {
		if d, ok := numeralDigits[r]; ok {
			return d
		}
		return r
	}, s)
}

// Top-level domains worth flagging as a bare "name.tld". A list, not [a-z]{2,},
// so that "e.g." or "no.1" never count; country and generic domains a Taiwan
// seller would plausibly use, plus the link shorteners (lin.ee, bit.ly, t.me).
const tlds = `com|net|org|tw|hk|cn|jp|io|me|cc|co|info|biz|shop|store|app|xyz|link|ly|gl|ee|page|site|online|top|vip|club|asia`

var (
	emailRe = regexp.MustCompile(`[a-z0-9._%+-]+\s?@\s?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}`)
	urlRe   = regexp.MustCompile(`(?:https?|ftp)\s?:\s?//|\bwww\s?\.\s?[a-z0-9-]`)
	// foo.com, foo.com.tw, lin.ee/abc, shop.example.co
	domainRe = regexp.MustCompile(`\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:` + tlds + `)\b`)
	// "foo . com", "foo dot com", "foo 點 com"
	spacedDomainRe = regexp.MustCompile(`\b[a-z0-9][a-z0-9-]+\s*(?:\.|\bdot\b|點)\s*(?:com|net|org|tw)\b`)
)

// hasDomain reports a domainRe match that really ends there. A hostname never
// has "-" right after its top-level domain, so "fruit.co-ferment" (a missing
// space) is prose (#1063); "shop.co-op.tw" still matches up to ".tw".
func hasDomain(s string) bool {
	for _, m := range domainRe.FindAllStringIndex(s, -1) {
		if e := m[1]; e+1 < len(s) && s[e] == '-' && s[e+1] >= 'a' && s[e+1] <= 'z' {
			continue
		}
		return true
	}
	return false
}

// Social handles. "line" alone is an English word ("a fine line"), so a handle
// needs an "id", a colon or an @ after the network's name, or a Chinese "add
// me on …" before it.
var (
	socialNets = `line|ig|fb|instagram|facebook|wechat|telegram|whatsapp|threads|賴`
	handleIDRe = regexp.MustCompile(`(?:^|[^a-z0-9])(?:` + socialNets + `)\s*(?:id|帳號|帳戶|號)\s*[:=]?\s*@?[a-z0-9._-]{2,}`)
	// "line" and "threads" are English words, so their colon form is wordNetSepRe.
	handleSepRe = regexp.MustCompile(`(?:^|[^a-z0-9])(?:ig|fb|instagram|facebook|wechat|telegram|whatsapp|賴)\s*[:=]\s*@?[a-z0-9._-]{2,}`)
	handleAtRe  = regexp.MustCompile(`(?:^|[^a-z0-9])(?:` + socialNets + `)\s*@\s?[a-z0-9._-]{2,}`)
	addMeRe     = regexp.MustCompile(`(?:加|私訊|私|密|聯絡|聯繫)\s*(?:我|好友)?\s*的?\s*(?:line|ig|fb|instagram|facebook|wechat|微信|臉書|賴)`)
)

// More ways to name a platform and send people there (#286). Bare "line" is
// left to the id / colon forms above, so "fine line" stays fine.
const platforms = `ig|instagram|fb|facebook|臉書|微信|威信|wechat|weixin|蝦皮|shopee|telegram|whatsapp|threads|小紅書|賴|line`

var (
	// "蝦皮搜尋 好咖啡", "ig 搜尋 coffee.lab", "臉書搜尋 …"
	searchRe = regexp.MustCompile(`(?:` + strings.ReplaceAll(platforms, "|line", "") + `)\s*(?:上|裡|內)?\s*(?:搜尋|搜索|搜|查詢|找)`)
	// "@roaster_tw" on its own: an @ in front of a handle-like word.
	bareHandleRe = regexp.MustCompile(`(?:^|[^a-z0-9._%+-])@([a-z0-9._]{3,})`)
	// "@1900m", "@94c", "@1800": an @ before a measurement, not a handle (#438).
	measurementRe = regexp.MustCompile(`^\d+(?:\.\d+)?(?:m|masl|msnm|meters?|metres?|ft|feet|c|degc|degrees?|g|grams?|ml|s|secs?|mins?|minutes?|h|hrs?|hours?|cc|k|bars?|rpm|clicks?)?\.?$`)
	// "ig coffee.lab", "line moni_123": a platform then a token with a dot,
	// underscore or digit in it.
	// "line" and "threads" are English words, so they go through wordNetNameRe.
	nameThenHandleRe = regexp.MustCompile(`(?:^|[^a-z0-9])(?:` + strings.NewReplacer("|threads", "", "|line", "").Replace(platforms) + `)\s*[:=@]?\s*[a-z][a-z0-9]*[._0-9][a-z0-9._]*`)
	// "FB 粉專：好咖啡", "臉書粉絲專頁", "粉專：…"
	pageRe = regexp.MustCompile(`(?:fb|facebook|臉書|ig|instagram)\s*(?:粉專|粉絲專頁|粉絲團|專頁)|粉專\s*[:=]\s*\S`)
	// "微信 wx12345", "wechat: abc123", or a bare "wx12345".
	wechatRe = regexp.MustCompile(`(?:微信|威信|wechat|weixin)\s*(?:號|id|帳號)?\s*[:=]?\s*[a-z0-9_-]*\d[a-z0-9_-]{3,}|(?:^|[^a-z0-9])wx[a-z0-9_-]*\d[a-z0-9_-]*`)
	// "roaster @ gmail": a mail provider after an @ (an obfuscated email).
	providerRe = regexp.MustCompile(`[a-z0-9._%+-]+\s*@\s*(?:gmail|yahoo|hotmail|outlook|icloud|msn|proton(?:mail)?|qq|163|pchome|livemail)\b`)
)

// "line" and "threads" are English words as well as networks: "bottom line:
// great", "Red Line SL34", "Flavour threads v60" are prose (#942). After them a
// value counts only when it looks like an ID; the "id" and "@" forms above
// still catch "line id abc" and "line @abc".
var (
	wordNetSepRe  = regexp.MustCompile(`(?:line|threads)\s*[:=]\s*(@?[a-z0-9._-]{2,})`)
	wordNetNameRe = regexp.MustCompile(`(?:line|threads)\s+([a-z][a-z0-9._]*)`)
)

// Words that, just before "line:", still mean a handle: "my line: moni".
var handleLeadWords = map[string]bool{"my": true, "our": true, "official": true, "add": true, "contact": true, "via": true, "on": true, "at": true}

// hasWordNetHandle reports "line: monicacafe" or "line moni_123", but not
// "clean line: citrus" or "finish line no.1".
func hasWordNetHandle(s string) bool {
	for _, m := range wordNetSepRe.FindAllStringSubmatchIndex(s, -1) {
		if !wordBoundaryBefore(s, m[0]) {
			continue
		}
		v := s[m[2]:m[3]]
		if strings.HasPrefix(v, "@") || isHandleToken(v) {
			return true
		}
		// A plain word after "line:" is a handle unless an English word comes
		// first ("bottom line: great", "Product line: single origin").
		if prev := wordBefore(s, m[0]); prev == "" || handleLeadWords[prev] {
			return true
		}
	}
	for _, m := range wordNetNameRe.FindAllStringSubmatchIndex(s, -1) {
		if wordBoundaryBefore(s, m[0]) && isHandleToken(s[m[2]:m[3]]) {
			return true
		}
	}
	return false
}

func wordBoundaryBefore(s string, i int) bool {
	if i == 0 {
		return true
	}
	c := s[i-1]
	return !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9')
}

// wordBefore returns the ASCII word just before index i, skipping spaces, or
// "" when something else (start of text, CJK, punctuation) comes first.
func wordBefore(s string, i int) string {
	j := i
	for j > 0 && (s[j-1] == ' ' || s[j-1] == '\t') {
		j--
	}
	if j == i {
		return ""
	}
	k := j
	for k > 0 && s[k-1] >= 'a' && s[k-1] <= 'z' {
		k--
	}
	return s[k:j]
}

// isHandleToken reports whether a word looks like an account ID rather than
// prose or a variety / brewer name: an underscore ("moni_cafe"), a dotted name
// with a part of three or more characters ("coffee.lab", not "e.g." or
// "no.1"), or digits with three or more letters ("moni123", not "SL34" or
// "V60").
func isHandleToken(v string) bool {
	v = strings.TrimLeft(strings.TrimRight(v, ".-_"), "@")
	if strings.Contains(v, "_") {
		return true
	}
	if parts := strings.Split(v, "."); len(parts) > 1 {
		for _, p := range parts {
			if len(p) >= 3 {
				return true
			}
		}
		return false
	}
	letters, digits := 0, 0
	for _, c := range v {
		switch {
		case c >= 'a' && c <= 'z':
			letters++
		case c >= '0' && c <= '9':
			digits++
		}
	}
	return letters >= 3 && digits >= 1
}

func hasSocialHandle(s string) bool {
	return handleIDRe.MatchString(s) || handleSepRe.MatchString(s) || handleAtRe.MatchString(s) || addMeRe.MatchString(s) ||
		searchRe.MatchString(s) || hasBareHandle(s) || nameThenHandleRe.MatchString(s) || hasWordNetHandle(s) ||
		pageRe.MatchString(s) || wechatRe.MatchString(s) || providerRe.MatchString(s)
}

// hasBareHandle looks for "@name" on its own, skipping measurements such as
// "grown @1900m" or "brew @94c" (#438), "@9bar", "@200rpm", "@15clicks" (#982),
// "@9bars", "@250grams", "@93degrees", "@6000ft" (#1084).
func hasBareHandle(s string) bool {
	for _, m := range bareHandleRe.FindAllStringSubmatch(s, -1) {
		if !measurementRe.MatchString(m[1]) {
			return true
		}
	}
	return false
}

// digitRun is a run of digit groups joined by phone-style separators: white
// space (line breaks too), a dash (ASCII, Unicode hyphens ‐ ‑, figure dash ‒,
// em dash —, horizontal bar ― (#1062) and minus −), a dot, a middle dot · ・ or a
// bracket, at most three in a row ("0912 - 345 - 678", #935). Commas, slashes and
// en dashes are not separators, so "1,900–2,200" or "2024/25" stay apart.
var digitRun = regexp.MustCompile(`\+?\d+(?:[\s\-.()\x{2010}\x{2011}\x{2012}\x{2014}\x{2015}\x{2212}\x{00B7}\x{30FB}]{1,3}\d+)*`)

var digitGroup = regexp.MustCompile(`\d+`)

// hasPhoneNumber looks for a Taiwan phone number among consecutive digit
// groups of each run: "0912-345-678", "+886 912 345 678", "(02) 2345-6789".
// Every window of whole groups is tried, so a price or year written just
// before the number ("NT$450 0912…") doesn't hide it.
// A calendar date, "2025.03.01" / "2025-3-8" / "2025/03/01". Two of them in a
// row ("2025.03.01 - 2025.04.30") would otherwise join into one digit run that
// holds a landline-shaped window ("03 01 2025 04", #945). Years 100–119 are
// Taiwan's ROC (民國) years, "114.03.05" (#991).
var calendarDateRe = regexp.MustCompile(`(?:(?:19|20)\d\d|1[01]\d)[./-](?:0?[1-9]|1[0-2])[./-](?:0?[1-9]|[12]\d|3[01])`)

// breakDates replaces each calendar date that stands on its own (no digit
// right before or after it) with a mark that ends a digit run.
func breakDates(s string) string {
	idx := calendarDateRe.FindAllStringIndex(s, -1)
	if idx == nil {
		return s
	}
	var b strings.Builder
	last := 0
	for _, m := range idx {
		if (m[0] > 0 && isASCIIDigit(s[m[0]-1])) || (m[1] < len(s) && isASCIIDigit(s[m[1]])) {
			continue
		}
		b.WriteString(s[last:m[0]])
		b.WriteString("|")
		last = m[1]
	}
	b.WriteString(s[last:])
	return b.String()
}

// monthYearAltRe is a month-year, month first ("03-2025", "3/2025") or year
// first ("2025-02", "2025.09", #1048), followed by white space and an altitude
// or altitude range with its unit ("1900m", "1900 masl", "1900-2100公尺",
// "1800 – 2000 m"). Joined, the digits read as a landline ("0320251900",
// #988); group 1 is the space between them.
var monthYearAltRe = regexp.MustCompile(`(?:(?:0?[1-9]|1[0-2])[./-](?:19|20)\d\d|(?:19|20)\d\d[./-](?:0?[1-9]|1[0-2]))(\s+)\d{3,4}(?:\s*[-\x{2013}~]\s*\d{3,4})?\s*(?:masl|m|公尺)`)

// breakMonthYearAltitude replaces the space between a month-year that stands
// on its own and the altitude after it with a mark that ends a digit run. The
// unit must end the word, so "1800 mobile" is not an altitude.
func breakMonthYearAltitude(s string) string {
	idx := monthYearAltRe.FindAllStringSubmatchIndex(s, -1)
	if idx == nil {
		return s
	}
	var b strings.Builder
	last := 0
	for _, m := range idx {
		if (m[0] > 0 && isASCIIDigit(s[m[0]-1])) || (m[1] < len(s) && isASCIILetter(s[m[1]])) {
			continue
		}
		b.WriteString(s[last:m[2]])
		b.WriteString("|")
		last = m[3]
	}
	b.WriteString(s[last:])
	return b.String()
}

func isASCIIDigit(c byte) bool { return c >= '0' && c <= '9' }

func isASCIILetter(c byte) bool { return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' }

func hasPhoneNumber(s string) bool {
	s = breakMonthYearAltitude(breakDates(s))
	for _, run := range digitRun.FindAllString(s, -1) {
		groups := digitGroup.FindAllString(run, -1)
		for i := range groups {
			if isPourSchedule(groups[i:]) {
				continue
			}
			n := ""
			for j := i; j < len(groups) && len(n) < 13; j++ {
				n += groups[j]
				if isTaiwanPhone(n) {
					return true
				}
			}
		}
	}
	return false
}

// isPourSchedule reports whether groups start with a lone "0" followed by at
// least three strictly increasing 2–3-digit groups: a pour-over schedule of
// cumulative water or seconds ("0-40-100-160-220", "0 30 60 90 120", #1049).
// No Taiwan number is written that way, so a window starting at that 0 is not
// tried; "0 9 1 2 …" and "0912 345 678" still are.
func isPourSchedule(groups []string) bool {
	if len(groups) < 4 || groups[0] != "0" {
		return false
	}
	prev := 0
	for _, g := range groups[1:4] {
		if len(g) < 2 || len(g) > 3 || g[0] == '0' {
			return false
		}
		v, _ := strconv.Atoi(g)
		if v <= prev {
			return false
		}
		prev = v
	}
	return true
}

// isTaiwanPhone reports whether a digits-only string is a Taiwan mobile
// (09 + 8 digits) or landline (0 + area code 2–8 + 7–8 digits), in national
// form or international form (886 without the leading 0, or 886 0…).
func isTaiwanPhone(n string) bool {
	if rest, ok := strings.CutPrefix(n, "886"); ok {
		n = "0" + strings.TrimPrefix(rest, "0")
	}
	if len(n) < 9 || n[0] != '0' {
		return false
	}
	switch {
	case n[1] == '9':
		return len(n) == 10
	case n[1] >= '2' && n[1] <= '8':
		return len(n) == 9 || len(n) == 10
	}
	return false
}
