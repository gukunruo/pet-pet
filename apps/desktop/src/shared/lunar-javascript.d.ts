// Minimal types for the parts of lunar-javascript 1.7.9 that the app uses. The package ships none.
declare module 'lunar-javascript' {
  export class Solar {
    static fromYmdHms(year: number, month: number, day: number, hour: number, minute: number, second: number): Solar
    static fromDate(date: Date): Solar
    getYear(): number
    getMonth(): number
    getDay(): number
    getHour(): number
    getMinute(): number
    getSecond(): number
    getLunar(): Lunar
  }

  export class Lunar {
    /** The solar term before this moment. With `wholeDay` the term of the day is used instead of the instant. */
    getPrevJieQi(wholeDay?: boolean): JieQi
    getNextJieQi(wholeDay?: boolean): JieQi
  }

  export class JieQi {
    getName(): string
    getSolar(): Solar
  }
}
