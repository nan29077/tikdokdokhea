/** 엑셀에서 한글이 깨지지 않게 BOM을 붙인 CSV 글자를 만듭니다. */
export function csvText(table: (string | number)[][]) {
  // 이름·상호처럼 사용자가 입력한 글자가 =, +, -, @로 시작하면 엑셀이 수식으로 실행하지 않도록 앞에 '를 붙입니다.
  const cell = (v: string | number) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : String(v ?? ''))
  return '\ufeff' + table.map((r) => r.map((v) => `"${cell(v).replaceAll('"', '""')}"`).join(',')).join('\r\n')
}

export function saveFile(name: string, text: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export const download = (name: string, table: (string | number)[][]) =>
  saveFile(name, csvText(table), 'text/csv;charset=utf-8')
