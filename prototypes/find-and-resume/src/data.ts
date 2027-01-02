export type Picture = 'forest' | 'morning' | 'hall' | 'nodes' | 'spheres'
export const {
  images,
  clip,
  duration: clipDuration,
  plan,
} = JSON.parse(document.getElementById('sample')!.textContent!) as {
  images: Record<Picture | 'logo' | 'poster', string>
  clip: string
  duration: number
  plan: string
}
export const macStudy = 'polkaMacStudy' in window
export const project = 'Свет и атмосфера'
export const root = 'Вся библиотека'
export const places = [project, 'Референсы', 'Материалы', 'Входящие']
export const kinds = ['Заметка', 'Изображение', 'Ссылка', 'PDF', 'Видео'] as const
export const tags = ['Свет', 'Пейзаж', 'Цвет', 'Шейдеры', 'Курс']
export type Material = {
  id: string
  title: string
  picture: Picture
  folder: string
  type: (typeof kinds)[number]
  tags: string[]
  days: number
  source?: string
  intro: string
  sections: [string, string][]
}
export const library: Material[] = [
  {
    id: 'fog',
    title: 'Утро в хвойном лесу',
    folder: project,
    picture: 'forest',
    type: 'Заметка',
    tags: ['Свет', 'Пейзаж'],
    days: 1,
    intro: 'Как сохранить силуэты деревьев и ощущение расстояния в утренней сцене.',
    sections: [
      [
        'Камера',
        'Начинаю с общего плана. Низ горизонта закрывают ели, а небо занимает чуть меньше половины кадра. Камеру фиксирую до работы со светом.',
      ],
      [
        'Крупные формы',
        'Убираю траву, мелкие ветки и камни. Пока хватает трёх групп деревьев. Если их силуэты слиплись на маленьком превью, детали уже не помогут.',
      ],
      [
        'Силуэт',
        'Ближнюю ель ставлю на границе левой трети. Справа сохраняю просвет до самого горизонта. Тонкие ветки хорошо читаются на фоне светлого неба.',
      ],
      [
        'Основной свет',
        'Солнце чуть выше верхушек дальнего леса. Угол подбираю по длине теней. На время проверки отключаю автоэкспозицию.',
      ],
      [
        'Воздушная перспектива',
        'Туман лучше всего заметен между вторым и третьим планом. У ближних елей оставляю чистые тёмные силуэты, дальние постепенно растворяю в свете.',
      ],
      [
        'Цвет на рассвете',
        'В тени оставляю холодный синий оттенок. Там, где туман подсвечен солнцем, добавляю немного охры. Так даже при низком контрасте видна глубина.',
      ],
      [
        'Тональная проверка',
        'Перевожу кадр в оттенки серого. Сравниваю самый тёмный силуэт с дальним лесом и слежу за небом. Оно не должно превращаться в сплошное белое пятно.',
      ],
      [
        'Контрольный кадр',
        'Сохраняю два рендера с одной точки. Выключаю туман на втором и проверяю, что композиция всё ещё держится на крупных формах.',
      ],
      [
        'На следующей итерации',
        'Снять ещё один вариант с более длинным фокусным расстоянием. Сравнить края деревьев при одинаковой экспозиции.',
      ],
    ],
  },
  {
    id: 'morning',
    title: 'Холодный рассвет',
    folder: 'Референсы',
    picture: 'morning',
    type: 'Изображение',
    tags: ['Свет', 'Пейзаж', 'Цвет'],
    days: 2,
    intro: 'Палитра горного пейзажа и ритм деревьев на дальнем плане.',
    sections: [
      [
        'Мягкий переход',
        'Сохранить лёгкий туман в низине. Светлая полоса над лесом отделяет силуэт гор от деревьев на переднем плане.',
      ],
      ['Палитра', 'От глубокого синего к приглушённой бирюзе в тенях, от молочного к тёплой охре в небе.'],
      ['Эскиз', 'Уменьшить картинку до размера открытки и проверить, остаётся ли виден склон.'],
    ],
  },
  {
    id: 'hall',
    title: 'Освещение с Lumen',
    folder: project,
    picture: 'hall',
    type: 'Ссылка',
    tags: ['Свет', 'Курс'],
    days: 3,
    source:
      'https://dev.epicgames.com/documentation/en-us/unreal-engine/lumen-global-illumination-and-reflections-in-unreal-engine',
    intro: 'Проверка отражённого света в аркаде. Записки к занятию по Unreal Engine.',
    sections: [
      [
        'Экспозиция',
        'Фиксирую камеру у входа и делаю снимок с прямым светом. Затем включаю отражения и смотрю на нижнюю часть арок.',
      ],
      [
        'Глубина',
        'В дальний пролёт добавляю объёмный туман. Сравниваю свет на ступенях и в нишах при той же экспозиции.',
      ],
      [
        'Цвет стен',
        'Тёплый отклик на полу появляется от стен. Сначала настраиваю материал в нейтральном свете, потом возвращаю вечернее солнце.',
      ],
    ],
  },
  {
    id: 'guide',
    title: 'Свет и глубина',
    folder: project,
    picture: 'morning',
    type: 'PDF',
    tags: ['Курс', 'Свет'],
    days: 6,
    intro: 'Иллюстрированный конспект о композиции и свете.',
    sections: [
      [
        'Глава 4. Воздух',
        'Утренний туман разделяет планы. Начни с лёгкой дымки вдали и сравни контраст соседних силуэтов.',
      ],
      [
        'Упражнение',
        'Подбери три крупных тональных пятна. Сохрани кадр и оставь на экране только эти пятна. Какое из них первым притягивает взгляд?',
      ],
    ],
  },
  {
    id: 'shader',
    title: 'Материалы в Unreal Engine',
    folder: 'Материалы',
    picture: 'spheres',
    type: 'Ссылка',
    tags: ['Шейдеры', 'Цвет'],
    days: 12,
    source: 'https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-materials',
    intro: 'Стекло, матовая краска и металл под одним источником света.',
    sections: [
      [
        'Шероховатость',
        'На трёх сферах меняю только Roughness. Слежу за шириной блика и светом на границе с тенью.',
      ],
      [
        'Проверка',
        'Переношу все три образца на улицу и в помещение. Сравниваю цвет поверхности на нейтральном сером фоне.',
      ],
    ],
  },
  {
    id: 'nodes',
    title: 'Графы и события в Blueprints',
    folder: 'Материалы',
    picture: 'nodes',
    type: 'Изображение',
    tags: ['Шейдеры'],
    days: 9,
    intro: 'Схема переключения основного и заполняющего света.',
    sections: [
      ['Порядок', 'Убираю длинные провода и выстраиваю основные события слева направо.'],
      [
        'Входы',
        'Параметры, которые придётся менять часто, выношу в отдельную группу. Цветные контакты помогают увидеть путь сигнала.',
      ],
    ],
  },
  {
    id: 'video',
    title: 'Как закрепить референс',
    folder: 'Входящие',
    picture: 'hall',
    type: 'Видео',
    tags: ['Курс'],
    days: 0,
    intro: 'Короткий разбор просмотра изображений рядом с рабочей сценой.',
    sections: [
      ['Сравнение', 'Оставь изображение поверх сцены, измени непрозрачность и подбери похожую композицию.'],
    ],
  },
  {
    id: 'sketch',
    title: 'Три материала',
    folder: 'Референсы',
    picture: 'spheres',
    type: 'Изображение',
    tags: [],
    days: 1,
    intro: 'Референс к упражнению с бликами на ровных и шероховатых поверхностях.',
    sections: [
      [
        'Ритм',
        'Смещаю цветной шар вперёд и чуть увеличиваю его. Два нейтральных шара по краям поддерживают композицию.',
      ],
    ],
  },
]
export const findMaterial = (id: string) => library.find((i) => i.id === id)!
export const photos = ['forest', 'hall', 'morning', 'spheres', 'nodes'].map((name) =>
  library.find((m) => m.picture === name)!
)
export const scenes = [
  {
    id: 'search',
    name: 'Поиск',
    hint: 'Смени область поиска и пролистай совпадения. Отправь найденное на доску.',
  },
  {
    id: 'reader',
    name: 'Чтение',
    hint: 'Перелистни страницу, измени масштаб и закрой книгу. Открой её снова.',
  },
  { id: 'menu', name: 'Меню', hint: 'Сравни три меню по клавишам 1–3. Найди полную заметку в Markdown.' },
  {
    id: 'look',
    name: 'Просмотр',
    hint: 'Q — просмотр. Shift+Q — окно поверх. Нажми на название окна, чтобы выбрать доску или материал.',
  },
  {
    id: 'ocr',
    name: 'Текст на снимках',
    hint: 'Найди Roughness или Multiply. В демо распознанный текст подготовлен заранее.',
  },
  { id: 'smart', name: 'Подборки', hint: 'Сохрани фильтр и добавь пример. Подборка обновится сама.' },
  {
    id: 'tabs',
    name: 'Вкладки',
    hint: macStudy
      ? '⌘T — выбрать папку или доску. ⌘W — закрыть вкладку. ⇧⌘T — вернуть её.'
      : 'Нажми «+», чтобы выбрать папку или доску. После закрытия вкладки рядом появится кнопка возврата.',
  },
] as const
export type Scene = (typeof scenes)[number]['id']
const text = (m: Material) =>
  [m.title, m.intro, ...m.sections.flat(), m.source || '', m.folder === 'Входящие' ? '' : m.folder].join(' ')
export const byTitle = (v: string) => v.trim().normalize('NFC').toLocaleLowerCase('ru').replace(/ё/g, 'е')
export const words = (q: string) =>
  [
    ...new Set(
      byTitle(q)
        .split(/\s+/)
        .filter((w) => w && !w.startsWith('#'))
    ),
  ].sort((a, b) => b.length - a.length)
export const matches = (m: Material, q: string) =>
  byTitle(q)
    .split(/\s+/)
    .every((w) =>
      w.startsWith('#') && w.length > 1
        ? m.tags.some((t) => byTitle(t) === w.slice(1))
        : byTitle(text(m)).includes(w)
    )
export const download = (name: string, content: string, mime = 'text/markdown') => {
  const uri = URL.createObjectURL(new Blob([content], { type: mime + ';charset=utf-8' }))
  const a = document.createElement('a')
  a.href = uri
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(uri), 30000)
}
export const savePref = (key: string, value: string) => {
  try {
    localStorage.setItem('polka.mock.v1.' + key, value)
    return true
  } catch {
    return false
  }
}
export const pref = (key: string) => {
  try {
    return localStorage.getItem('polka.mock.v1.' + key) || ''
  } catch {
    return ''
  }
}
export function setHash(id: Scene) {
  const url = new URL(location.href)
  url.hash = id
  try {
    history.replaceState(null, '', url)
  } catch {
    location.hash = id
  }
}
