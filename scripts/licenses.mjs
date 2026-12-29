import fs from 'node:fs'
const list = Object.entries(JSON.parse(fs.readFileSync('package-lock.json')).packages).filter(
  ([name]) => name,
)
const rows = list.map(([name, data]) =>
  [name.split('node_modules/').at(-1), data.version, data.license || '待核对'].join(' | '),
)
console.log(
  [
    '# 锁定依赖清单',
    '',
    '包含构建和测试依赖及可选平台包，元数据来自 package-lock.json。与安装目录的实际分发范围分别核对。',
    '',
    '软件包 | 锁定版本 | 上游声明',
    '---|---|---',
    ...rows.sort(),
  ].join('\n'),
)
