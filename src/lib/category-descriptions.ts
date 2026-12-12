import type {
  FacialMetrics,
  PslCategoryDescriptions,
  PslCategoryScores,
  ScaleMode,
} from "@/types/psl";

export const LOCALE_LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  zh: "Simplified Chinese",
  hi: "Hindi",
  es: "Spanish",
  fr: "French",
  ar: "Arabic",
  bn: "Bengali",
  pt: "Portuguese",
  ru: "Russian",
  id: "Indonesian",
};

function levelBand(scorePsl: number): "high" | "mid" | "low" {
  if (scorePsl >= 5.0) return "high";
  if (scorePsl >= 3.6) return "mid";
  return "low";
}

interface BandCopy {
  high: string;
  mid: string;
  low: string;
}

interface LocaleTemplates {
  harmony: BandCopy;
  dimorphism: BandCopy;
  angularity: BandCopy;
  miscellaneous: BandCopy;
}

const FALLBACK_TEMPLATES: Record<string, LocaleTemplates> = {
  en: {
    harmony: {
      high: "Facial thirds, midface compactness, and bilateral eye-to-mouth spacing align cohesively with balanced left-to-right symmetry.",
      mid: "Overall facial proportions sit in an everyday balanced range, with minor asymmetries or slight vertical thirds variation keeping harmony moderate.",
      low: "Noticeable imbalance across facial thirds, midface height, or left-to-right alignment pulls overall structural cohesion below average.",
    },
    dimorphism: {
      high: "Strong sex-typed craniofacial cues—cheekbone breadth, orbital/brow framing, and lower-third proportion—reinforce a distinct structural presence.",
      mid: "Secondary skeletal cues in the brow, cheekbones, and chin width read moderately, blending neutral softness with mild structural projection.",
      low: "Soft orbital/brow projection and narrower cheek-to-jaw proportions reduce distinct sex-typed skeletal contrast across the face.",
    },
    angularity: {
      high: "Crisp zygomatic-to-gonial taper and a clean mandibular border create visible skeletal definition with minimal soft-tissue masking.",
      mid: "Moderate bone edges appear along the cheek and jaw line, though mild lower-face fullness softens sharp gonial transitions.",
      low: "Rounded cheek contours and soft mandibular borders obscure underlying bone edges, limiting crisp shadow definition.",
    },
    miscellaneous: {
      high: "Cohesive eye-area framing, even skin clarity, balanced lip-to-nose proportions, and natural facial contrast lift overall visual appeal.",
      mid: "Supporting details—skin evenness, under-eye freshness, and nose-to-lip balance—read average without standout eye-area halos or severe flaws.",
      low: "Softness in the eye area, uneven skin tone, under-eye fatigue, or nose/lip proportion shifts noticeably restrain overall feature polish.",
    },
  },
  zh: {
    harmony: {
      high: "三庭比例、中庭紧凑度与左右对称性衔接自然，五官整体协调度突出。",
      mid: "面部整体比例处于日常均衡水平，轻微的不对称或三庭差异使协调度保持中等。",
      low: "三庭长度、中庭比例或左右对称度存在较明显偏差，拉低了整体结构和谐感。",
    },
    dimorphism: {
      high: "眉弓支撑、颧骨宽度与下庭轮廓表现出鲜明的骨骼性别特征与立体气场。",
      mid: "眉眼立体度与下颌宽度表现温和，骨相特征与柔和轮廓并存。",
      low: "眉眼纵深、颧骨及下巴轮廓偏平缓，使面部性别骨相特征不够鲜明。",
    },
    angularity: {
      high: "颧骨至下颌角的收窄线条清晰，下颌缘锐利且少有软组织遮挡。",
      mid: "颊部与下颌可见一定骨骼转折，但轻度软组织丰满度弱化了轮廓锐度。",
      low: "面颊较圆润且下颌缘线条偏柔和，骨相棱角与明暗分界不够清晰。",
    },
    miscellaneous: {
      high: "眼部形态、肤质均匀度、鼻唇比例与五官对比度配合出色，提升了整体耐看度。",
      mid: "肤质、眼周状态与鼻唇细节表现中等，整体干净但缺乏突出加分项。",
      low: "眼周疲态、肤色均匀度或鼻唇比例偏移对细节精致度造成一定限制。",
    },
  },
  hi: {
    harmony: {
      high: "चेहरे के तीनों हिस्से, मिडफेस अनुपात और बाएं-दाएं हिस्से का संतुलन काफी सुसंगत और आकर्षक दिखता है।",
      mid: "चेहरे के अनुपात सामान्य और संतुलित हैं, हालांकि हल्की असममिति या लंबाई में मामूली अंतर स्कोर को मध्यम रखता है।",
      low: "चेहरे के तीनों भागों या बाएं-दाएं संतुलन में स्पष्ट असमानता समग्र सामंजस्य को औसत से नीचे रखती है।",
    },
    dimorphism: {
      high: "ब्राउ रिज़, चीकबोन की चौड़ाई और निचले चेहरे का ढांचा स्पष्ट और मजबूत स्ट्रक्चरल पहचान दिखाता है।",
      mid: "माथे, गाल की हड्डी और ठोड़ी का आकार मध्यम स्तर का है, जिसमें संतुलित कोमलता और संरचना दोनों दिखते हैं।",
      low: "कमजोर ब्रो-ऑर्बिटल प्रोजेक्शन और संकीर्ण जबड़े का अनुपात चेहरे के प्रमुख स्ट्रक्चरल कॉन्ट्रास्ट को कम करता है।",
    },
    angularity: {
      high: "चीकबोन से जॉलाइन तक का कटाव और निचले जबड़े की रेखा स्पष्ट, शार्प और बिना भारी सॉफ्ट-टिश्यू के दिखती है।",
      mid: "गाल और जबड़े की हड्डी का आकार दिखता है, लेकिन हल्की सॉफ्टनेस किनारों की तीव्रता को कुछ कम करती है।",
      low: "गोल गाल और नरम जॉलाइन बॉर्डर हड्डी के कोणीय उभार को स्पष्ट रूप से उभरने नहीं देते।",
    },
    miscellaneous: {
      high: "आंखों की बनावट, त्वचा की स्पष्टता, नाक-होंठ का अनुपात और फेशियल कॉन्ट्रास्ट कुल आकर्षण को बढ़ाते हैं।",
      mid: "त्वचा की बनावट, आंखों के नीचे की ताजगी और नाक-होंठ के फीचर्स बिना किसी बड़ी कमी के सामान्य स्तर पर हैं।",
      low: "आंखों के आसपास थकान, त्वचा की असमानता या नाक-होंठ अनुपात का असंतुलन फीचर्स की चमक को सीमित करता है।",
    },
  },
  es: {
    harmony: {
      high: "Los tercios faciales, el tercio medio y la simetría bilateral muestran una cohesión estructural muy equilibrada.",
      mid: "Las proporciones generales son equilibradas dentro de la media, con ligeras variaciones de simetría que moderan la armonía.",
      low: "Los desajustes entre los tercios verticales, el tercio medio o la simetría lateral reducen la cohesión facial global.",
    },
    dimorphism: {
      high: "La proyección supraorbital, el ancho cigomático y las proporciones del tercio inferior refuerzan rasgos óseos bien definidos.",
      mid: "Las señales óseas de cejas, pómulos y mentón se sitúan en un punto intermedio con proyección moderada.",
      low: "Una proyección orbital suave y menor amplitud mandibular atenúan el contraste estructural del rostro.",
    },
    angularity: {
      high: "La transición de pómulos a mandíbula y el borde mandibular muestran definición ósea limpia y marcada.",
      mid: "Se aprecian líneas óseas moderadas en mejillas y mandíbula, suavizadas por algo de tejido blando inferior.",
      low: "Los contornos redondeados en mejillas y mandíbula suavizan las aristas óseas y reducen la definición angular.",
    },
    miscellaneous: {
      high: "La zona ocular, la uniformidad de la piel y el equilibrio nariz-labios aportan contraste y acabado visual sólido.",
      mid: "Los detalles de piel, ojeras y proporción nasal/labial se mantienen en un rango cotidiano equilibrado.",
      low: "La fatiga periocular, irregularidades cutáneas o desajustes en nariz y labios restan pulido visual al conjunto.",
    },
  },
  fr: {
    harmony: {
      high: "Les tiers du visage, la compacité du tiers médian et la symétrie bilatérale s'alignent avec une belle cohérence.",
      mid: "Les proportions générales restent équilibrées dans la moyenne, avec de légères asymétries modérant l'harmonie globale.",
      low: "Des écarts notables entre les tiers verticaux ou la symétrie gauche-droite réduisent la cohésion structurelle.",
    },
    dimorphism: {
      high: "Le relief de l'arcade, la largeur zygomatique et la base mandibulaire affirment une structure osseuse marquée.",
      mid: "Les repères osseux des sourcils, pommettes et du menton restent modérés entre douceur et projection.",
      low: "Une projection orbitale discrète et un rapport mâchoire/pommettes plus étroit atténuent le relief structurel.",
    },
    angularity: {
      high: "La transition pommettes-mâchoire et le contour mandibulaire affichent une netteté osseuse bien tracée.",
      mid: "Des angles osseux modérés sont visibles mais légèrement adoucis par les tissus mous du bas du visage.",
      low: "Des joues plus rondes et une ligne mandibulaire douce masquent la définition angulaire du squelette.",
    },
    miscellaneous: {
      high: "Le regard, la netteté du teint, l'équilibre nez-lèvres et le contraste facial renforcent nettement l'ensemble.",
      mid: "La qualité de peau, le contour des yeux et les proportions nez-lèvres restent globalement moyens et équilibrés.",
      low: "Des cernes marqués, un grain de peau irrégulier ou un déséquilibre nez-lèvres freinent la finition des traits.",
    },
  },
  ar: {
    harmony: {
      high: "تتناسق أثلاث الوجه وارتفاع منتصف الوجه والتماثل الجانبي بانسجام هيكلي واضح ومتوازن.",
      mid: "تقع نسب الوجه في نطاق متوازن متوسط، مع تباينات طفيفة في التماثل تحد من درجة الانسجام.",
      low: "يؤدي عدم توازن أثلاث الوجه أو التماثل الجانبي إلى خفض التماسك البصري العام للوجه.",
    },
    dimorphism: {
      high: "يعزز بروز الحاجب واتساع عظام الوجنتين وبنية الفك والذقن حضوراً هيكلياً واضح المعالم.",
      mid: "تبدو ملامح الحاجب والوجنتين والذقن متوسطة البروز مع مزيج متوازن من النعومة والبنية.",
      low: "يقلل ضعف بروز محيط العين وضيق تناسب الفك مقارنة بالوجنتين من التباين البنيوي المميز.",
    },
    angularity: {
      high: "يظهر تدرج عظام الوجنتين نحو زاوية الفك وحدوده السفلى بحدة ونقاء بعيداً عن الامتلاء المفرط.",
      mid: "تظهر بعض الزوايا العظمية في الفك والوجنتين لكنها تلين قليلاً بسبب امتلاء الأنسجة الرخوة.",
      low: "تغطي استدارة الخدين ونعومة حدود الفك الحواف العظمية وتحد من وضوح الزوايا الحادة.",
    },
    miscellaneous: {
      high: "يسهم تناسق منطقة العين وصفاء البشرة وتوازن الأنف والشفاه مع التباين اللوني في رفع الجاذبية العامة.",
      mid: "تبدو جودة البشرة ونضارة محيط العين وتناسب الأنف والشفاه ضمن المعدل الطبيعي المعتاد.",
      low: "تؤثر علامات إرهاق تحت العين أو عدم تجانس البشرة أو اختلال نسب الأنف والشفاه على صفاء الملامح.",
    },
  },
  bn: {
    harmony: {
      high: "মুখের তিন ভাগ, মিডফেস সামঞ্জস্য এবং বাম-ডান প্রতিসাম্য বেশ সুগঠিত ও ভারসাম্যপূর্ণ দেখায়।",
      mid: "সামগ্রিক অনুপাত সাধারণ গড় পর্যায়ে রয়েছে, তবে সামান্য অসামঞ্জস্য হারমনিকে মাঝারি সীমায় রাখে।",
      low: "মুখের তিন অংশ বা দুই পাশের প্রতিসাম্যের স্পষ্ট ব্যবধান সামগ্রিক গঠনগত মিলকে কমিয়ে দেয়।",
    },
    dimorphism: {
      high: "ভ্রু-হাড়ের প্রজেকশন, চিকবোনের চওড়া ভাব ও চোয়ালের দৃঢ়তা স্পষ্ট স্ট্রাকচারাল বৈশিষ্ট্য তৈরি করে।",
      mid: "কপাল, গালের হাড় ও থুতনির প্রজেকশন মাঝারি মাত্রার, যেখানে কোমলতা ও গঠনের মিশ্রণ রয়েছে।",
      low: "অরবিটাল প্রজেকশন কম হওয়া এবং চিক-টু-জ অনুপাত সংকীর্ণ হওয়ায় স্পষ্ট হাড়ের কনট্রাস্ট কমে যায়।",
    },
    angularity: {
      high: "চিকবোন থেকে গনিয়াল অ্যাঙ্গেল পর্যন্ত রেখা ও জলাইন বেশ পরিষ্কার এবং তীক্ষ্ণভাবে ফুটে উঠেছে।",
      mid: "গাল ও চোয়ালে মাঝারি হাড়ের গঠন দেখা যায়, তবে সামান্য সফট টিস্যু ধারালো ভাব কমিয়ে দেয়।",
      low: "গালের গোলাকার ভাব ও নরম জলাইন হাড়ের তীক্ষ্ণ প্রান্তগুলোকে ঢেকে রাখে।",
    },
    miscellaneous: {
      high: "চোখের গঠন, ত্বকের মসৃণতা, নাক-ঠোঁটের অনুপাত ও ফেসিয়াল কনট্রাস্ট সামগ্রিক সৌন্দর্য বাড়ায়।",
      mid: "ত্বকের পরিচ্ছন্নতা, চোখের নিচের অবস্থা এবং নাক-ঠোঁটের ভারসাম্য স্বাভাবিক গড় পর্যায়ে আছে।",
      low: "চোখের নিচে ক্লান্তি, ত্বকের অসমানতা বা নাক-ঠোঁটের অনুপাতের ত্রুটি সামগ্রিক ফিনিশকে সীমিত করে।",
    },
  },
  pt: {
    harmony: {
      high: "Os terços faciais, a compacidade do terço médio e a simetria bilateral apresentam excelente coesão estrutural.",
      mid: "As proporções gerais permanecem equilibradas na média, com pequenas assimetrias moderando a harmonia.",
      low: "Desequilíbrios entre os terços verticais, terço médio ou simetria lateral reduzem a harmonia facial.",
    },
    dimorphism: {
      high: "Projeção supraorbital, largura zigomática e proporção do terço inferior reforçam traços ósseos bem definidos.",
      mid: "Os traços ósseos de sobrancelha, maçãs do rosto e queixo aparecem de forma moderada e equilibrada.",
      low: "Projeção orbital discreta e menor largura mandibular reduzem o contraste estrutural do rosto.",
    },
    angularity: {
      high: "A transição das maçãs do rosto ao ângulo mandibular e a borda da mandíbula mostram nitidez óssea limpa.",
      mid: "Há contornos ósseos moderados na mandíbula e bochechas, suavizados por leve volume de tecido mole.",
      low: "Bochechas arredondadas e linha mandibular suave encobrem as arestas ósseas e reduzem a definição angular.",
    },
    miscellaneous: {
      high: "Área ocular coesa, pele uniforme, equilíbrio entre nariz e lábios e bom contraste elevam o visual geral.",
      mid: "Uniformidade da pele, frescor abaixo dos olhos e proporção nariz-lábios mantêm-se dentro do esperado.",
      low: "Olheiras, textura irregular da pele ou desproporção entre nariz e lábios limitam o refinamento dos traços.",
    },
  },
  ru: {
    harmony: {
      high: "Лицевые трети, компактность средней зоны и двусторонняя симметрия образуют цельную, сбалансированную пропорцию.",
      mid: "Общие пропорции укладываются в ровную норму, а легкая асимметрия удерживает гармонию на среднем уровне.",
      low: "Заметный дисбаланс третей лица, средней зоны или левой и правой сторон снижает общую согласованность черт.",
    },
    dimorphism: {
      high: "Проекция надбровных дуг, ширина скул и пропорции нижней челюсти создают выразительный костный рельеф.",
      mid: "Черты надбровья, скул и подбородка выражены умеренно, сочетая спокойную мягкость и базовую опору.",
      low: "Сглаженная область глазниц и более узкое соотношение скул и челюсти ослабляют структурный контраст.",
    },
    angularity: {
      high: "Четкий переход от скул к углу нижней челюсти и чистый мандибулярный контур подчеркивают костную резкость.",
      mid: "Костные линии скул и челюсти прослеживаются умеренно, но мягкие ткани нижней трети сглаживают углы.",
      low: "Округлый объем щек и мягкий край челюсти скрывают костные грани и уменьшают угловатость.",
    },
    miscellaneous: {
      high: "Выразительная зона глаз, ровная кожа, гармоничное соотношение носа и губ и контраст усиливают внешность.",
      mid: "Качество кожи, свежесть зоны под глазами и пропорции носа с губами выглядят ровно и естественно.",
      low: "Усталость под глазами, неровный тон кожи или сдвиг пропорций носа и губ снижают аккуратность деталей.",
    },
  },
  id: {
    harmony: {
      high: "Proporsi sepertiga wajah, kepadatan midface, dan simetri kiri-kanan tersusun selaras dengan keseimbangan kuat.",
      mid: "Proporsi wajah berada pada tingkat seimbang sehari-hari, dengan sedikit asimetri ringan yang menahan skor di tengah.",
      low: "Ketidakseimbangan pada sepertiga wajah, tinggi midface, atau simetri kiri-kanan menurunkan kohesi struktur.",
    },
    dimorphism: {
      high: "Proyeksi tulang alis, lebar tulang pipi, dan proporsi rahang bawah membentuk karakter struktur yang jelas.",
      mid: "Ciri tulang di alis, pipi, dan dagu tampak moderat, memadukan kehalusan alami dengan proyeksi dasar.",
      low: "Proyeksi orbital yang datar dan rasio pipi-ke-rahang yang sempit mengurangi kontras struktur wajah.",
    },
    angularity: {
      high: "Garis tulang pipi ke sudut rahang serta batas mandibula tampak tegas dan bersih tanpa banyak jaringan lunak.",
      mid: "Garis tulang pipi dan rahang mulai terlihat jelas, meski sedikit volume jaringan lunak melembutkan sudutnya.",
      low: "Kontur pipi yang bulat dan batas rahang lunak menutupi ketegasan sudut tulang di bagian bawah wajah.",
    },
    miscellaneous: {
      high: "Bentuk area mata, kejernihan kulit, proporsi hidung-bibir, serta kontras warna wajah mengangkat daya tarik visual.",
      mid: "Kerataan kulit, kesegaran area bawah mata, dan keseimbangan hidung-bibir tampil wajar tanpa cacat menonjol.",
      low: "Kelelahan di bawah mata, tekstur kulit kurang rata, atau ketidakseimbangan hidung-bibir membatasi kerapian fitur.",
    },
  },
};

export function buildLocalizedCategoryDescriptions(
  locale: string,
  categories: PslCategoryScores,
  _metrics?: FacialMetrics,
  _mode?: ScaleMode
): PslCategoryDescriptions {
  const templates = FALLBACK_TEMPLATES[locale] ?? FALLBACK_TEMPLATES.en;
  return {
    harmony: templates.harmony[levelBand(categories.harmony)],
    dimorphism: templates.dimorphism[levelBand(categories.dimorphism)],
    angularity: templates.angularity[levelBand(categories.angularity)],
    miscellaneous: templates.miscellaneous[levelBand(categories.miscellaneous)],
  };
}
