import { useSyncExternalStore } from 'react'

const compactQuery = '(max-width: 639px), (max-height: 575px)'

function subscribeToLayout(onChange: () => void) {
  const layout = window.matchMedia(compactQuery)
  layout.addEventListener('change', onChange)
  return () => layout.removeEventListener('change', onChange)
}

export function useCompactTable() {
  return useSyncExternalStore(subscribeToLayout, () => window.matchMedia(compactQuery).matches, () => false)
}

// 以绒面宽高的百分比定位，0 号始终朝向当前玩家。桌面与小屏分别留出公共牌区域。
type Positions = Record<number, [number, number][]>

const desktopSeats: Positions = {
  2: [[50, 86], [50, 12]],
  3: [[50, 86], [14, 28], [86, 28]],
  4: [[50, 86], [10, 48], [50, 12], [90, 48]],
  5: [[50, 86], [10, 62], [22, 16], [78, 16], [90, 62]],
  6: [[50, 86], [10, 65], [12, 26], [50, 12], [88, 26], [90, 65]],
  9: [[50, 86], [22, 80], [10, 56], [14, 25], [34, 12], [66, 12], [86, 25], [90, 56], [78, 80]],
}

const mobileSeats: Positions = {
  2: [[50, 86], [50, 12]],
  3: [[50, 86], [17, 23], [83, 23]],
  4: [[50, 86], [14, 71], [50, 12], [86, 71]],
  5: [[50, 86], [14, 71], [18, 17], [82, 17], [86, 71]],
  6: [[50, 86], [14, 71], [15, 22], [50, 12], [85, 22], [86, 71]],
  9: [[50, 86], [17, 79], [12, 56], [13, 33], [29, 11], [71, 11], [87, 33], [88, 56], [83, 79]],
}

const desktopBets: Positions = {
  2: [[50, 66], [50, 28]],
  3: [[50, 66], [26, 35], [74, 35]],
  4: [[50, 66], [21, 48], [50, 28], [79, 48]],
  5: [[50, 66], [23, 58], [30, 30], [70, 30], [77, 58]],
  6: [[50, 66], [23, 58], [24, 34], [50, 28], [76, 34], [77, 58]],
  9: [[50, 66], [30, 62], [21, 52], [24, 34], [39, 28], [61, 28], [76, 34], [79, 52], [70, 62]],
}

const mobileBets: Positions = {
  2: [[50, 67], [50, 27]],
  3: [[50, 67], [33, 30], [67, 30]],
  4: [[50, 67], [34, 61], [50, 27], [66, 61]],
  5: [[50, 67], [34, 61], [34, 30], [66, 30], [66, 61]],
  6: [[50, 67], [34, 61], [34, 30], [50, 27], [66, 30], [66, 61]],
  9: [[50, 67], [33, 69], [30, 60], [30, 30], [39, 23], [61, 23], [70, 30], [70, 60], [67, 69]],
}

export function tablePositions(count: number, mobile: boolean) {
  const seats = mobile ? mobileSeats : desktopSeats
  const bets = mobile ? mobileBets : desktopBets
  return { seats: seats[count] ?? seats[6], bets: bets[count] ?? bets[6] }
}
