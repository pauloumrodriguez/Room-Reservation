export const BUILDING_TIME_ZONE = 'America/Sao_Paulo';

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: BUILDING_TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
});

export function toLocalParts(instant: Date): LocalParts {
  const parts = formatter.formatToParts(instant);

  function read(type: Intl.DateTimeFormatPartTypes): number {
    const part = parts.find((item) => item.type === type);
    if (part === undefined) {
      throw new Error(`Missing date part: ${type}`);
    }
    return Number(part.value);
  }

  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
  };
}
