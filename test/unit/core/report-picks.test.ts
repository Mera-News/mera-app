// An error report or breadcrumb travels with the account id, so its data must never name what the
// reader picked or opened: a publication, source, article, cluster, story, place or URL.
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import ts from 'typescript';

const ROOT = join(__dirname, '../../..');
const REPORT = /^(logger|ctx\.logger|Sentry)\.(debug|info|warn|error|captureException|captureMessage|addBreadcrumb)$|reportQueryError$/;
const PICK_KEY = /^(publisher|publication|source|article|suggestion|candidate|cluster|stableCluster|story|place|country|city)(Id|Ids|Name|Names|Key|Code|Url|Uri)$|^(countryCode|country|city|publisher|publication|url|uri|href|link|data|after|cursor)$|Url$/i;
// An article row's id or address, whatever the key is called.
const PICK_VALUE = /\b(article|suggestion|publisher|publication|candidate)\??\.(_?id|name|url)\b|\b(articleId|suggestionId|publisherId|publicationName|sourceName|articleUrl|url)\b/;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? [] : files(path);
    return /\.tsx?$/.test(e.name) ? [path] : [];
  });
}

function offenders(path: string): string[] {
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const flag = (node: ts.Node) =>
    found.push(`${path.slice(ROOT.length + 1)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${node.getText()}`);
  const inArgs = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
      // A model's download address is not something the reader opened.
      if (node.name.getText() !== 'modelUrl' && PICK_KEY.test(node.name.getText())) return flag(node);
      if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.initializer) && PICK_VALUE.test(node.initializer.text)) return flag(node);
      if (ts.isPropertyAssignment(node) && ts.isPropertyAccessExpression(node.initializer) && PICK_VALUE.test(node.initializer.getText())) return flag(node);
    }
    if (ts.isTemplateExpression(node) && node.templateSpans.some((s) => PICK_VALUE.test(s.expression.getText()))) return flag(node);
    ts.forEachChild(node, inArgs);
  };
  const walk = (node: ts.Node) => {
    if (ts.isCallExpression(node) && REPORT.test(node.expression.getText().replace(/\?\./g, '.'))) node.arguments.forEach(inArgs);
    ts.forEachChild(node, walk);
  };
  walk(source);
  return found;
}

it('no report or breadcrumb names a publication, source, article, cluster, story, place or URL', () => {
  expect(['app', 'components', 'lib'].flatMap((d) => files(join(ROOT, d))).flatMap(offenders)).toEqual([]);
});
