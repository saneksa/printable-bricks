// Одноразовая отладка фикстуры раскладки (не часть тестов).
const LAYOUT_FIXTURE = [
  'TRACK_WIDTH = 40;',
  'CURVE_RADII = [["Short", 90]];',
  'TRACK_COMMAND_SETS = [',
  '  ["STR", [["straight", ["straight", [["length", 54], ["parent", null], ["connectorA", "Female"], ["connectorB", "Male"]]]]]],',
  '  ["CRV", [["curve", ["curve", [["curveType", "Short"], ["curveDir", "Left"], ["curveAngle", 90], ["parent", null], ["connectorA", "Female"], ["connectorB", "Male"]]]]]],',
  '  ["SWT", [',
  '    ["main", ["straight", [["length", 144], ["parent", null], ["connectorA", "Female"], ["connectorB", "Male"]]]]],',
  '    ["branch", ["curve", ["curve", [["curveType", "Short"], ["curveDir", "Left"], ["curveAngle", 45], ["parent", ["parentId", "main", "jointSrc", 0.5, "jointDest", 0, "jointRot", 45]], ["connectorB", "Male"]]]]]]',
  '  ]],',
].join('\n');
const body = '[' + LAYOUT_FIXTURE.slice(LAYOUT_FIXTURE.indexOf('TRACK_COMMAND_SETS = [') + 'TRACK_COMMAND_SETS = ['.length) + ']';
const fixed = body.replace(/,(\s*\])$/, '$1');
console.log('длина:', body.length, fixed.length);
console.log('вокруг 644:', JSON.stringify(fixed.slice(620, 680)));
try {
  const parsed = JSON.parse(fixed);
  console.log('OK:', parsed.length, parsed.map(p => p[0]).join(','));
} catch (e) {
  console.log('FAIL:', e.message);
}
