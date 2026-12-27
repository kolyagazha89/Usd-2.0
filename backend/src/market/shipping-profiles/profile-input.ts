import { BadRequestException } from '@nestjs/common';

const invalid = (message: string): never => {
  throw new BadRequestException(message);
};
type Input = Record<string, unknown>;
function object(value: unknown): Input {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    invalid('Ожидается объект.');
  return value as Input;
}
function exact(row: Input, keys: string[]) {
  if (
    Object.keys(row).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(row, k))
  )
    invalid('Проверьте поля и выбранный режим.');
}
function integer(
  v: unknown,
  min: number,
  max: number,
  message: string,
): number {
  return typeof v === 'number' &&
    Number.isSafeInteger(v) &&
    v >= min &&
    v <= max
    ? v
    : invalid(message);
}
function revision(v: unknown) {
  return integer(v, 0, 2147483646, 'Отсутствует актуальная версия настроек.');
}
export function parentId(v: unknown): string {
  return typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v)
    ? v
    : invalid('Некорректный идентификатор.');
}
export function packageInput(value: unknown) {
  const x = object(value),
    expected = revision(x.expectedRevision);
  const base = ['expectedRevision', 'packageMode'];
  if (x.packageMode === 'UNMEASURED') {
    exact(x, base);
    return {
      expected,
      data: {
        packageMode: 'UNMEASURED',
        grossWeightGrams: null,
        lengthCm: null,
        widthCm: null,
        heightCm: null,
      },
    };
  }
  exact(x, [...base, 'grossWeightGrams', 'lengthCm', 'widthCm', 'heightCm']);
  if (x.packageMode !== 'SEALED_UNIT')
    invalid('Для расчёта нужна упаковка одной единицы товара.');
  const cm = (n: unknown) =>
    integer(
      n,
      1,
      3000,
      'Укажите размеры закрытой упаковки в целых сантиметрах.',
    );
  return {
    expected,
    data: {
      packageMode: 'SEALED_UNIT',
      grossWeightGrams: integer(
        x.grossWeightGrams,
        1,
        2000000,
        'Укажите массу брутто в целых граммах.',
      ),
      lengthCm: cm(x.lengthCm),
      widthCm: cm(x.widthCm),
      heightCm: cm(x.heightCm),
    },
  };
}
export function originInput(value: unknown) {
  const x = object(value),
    expected = revision(x.expectedRevision),
    base = ['expectedRevision', 'dispatchMode'];
  if (x.dispatchMode === 'DISABLED') {
    exact(x, base);
    return {
      expected,
      data: {
        carrier: 'CDEK',
        dispatchMode: 'DISABLED',
        cityCode: null,
        pointCode: null,
        originAddress: null,
      },
    };
  }
  const cityCode = integer(
    x.cityCode,
    1,
    2147483647,
    'Введите код города СДЭК.',
  );
  if (x.dispatchMode === 'DROP_OFF') {
    exact(x, [...base, 'cityCode', 'pointCode']);
    if (
      typeof x.pointCode !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,32}$/.test(x.pointCode)
    )
      invalid('Введите код пункта сдачи СДЭК.');
    return {
      expected,
      data: {
        carrier: 'CDEK',
        dispatchMode: 'DROP_OFF',
        cityCode,
        pointCode: x.pointCode as string,
        originAddress: null,
      },
    };
  }
  if (x.dispatchMode !== 'COURIER_PICKUP')
    invalid('Выберите способ передачи посылки.');
  exact(x, [...base, 'cityCode', 'originAddress']);
  const addr = x.originAddress;
  if (
    typeof addr !== 'string' ||
    /[\u0000-\u001f\u007f]/.test(addr) ||
    [...addr.trim()].length < 5 ||
    [...addr.trim()].length > 300
  )
    invalid('Введите адрес забора со склада (5–300 символов).');
  return {
    expected,
    data: {
      carrier: 'CDEK',
      dispatchMode: 'COURIER_PICKUP',
      cityCode,
      pointCode: null,
      originAddress: (addr as string).trim(),
    },
  };
}
