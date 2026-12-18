import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const boundaryFile = resolve(here, '../data/vidarbha-boundaries.json');

let boundaryDataset = null;
function loadBoundaries() {
    if (boundaryDataset) return boundaryDataset;
    try {
        boundaryDataset = JSON.parse(readFileSync(boundaryFile, 'utf8'));
    } catch {
        boundaryDataset = {
            source: 'OpenStreetMap contributors (boundaries pending fetch)',
            attribution: '© OpenStreetMap contributors (ODbL)',
            datasetVersion: '2026-12-18',
            districts: {}
        };
    }
    return boundaryDataset;
}

export const VIDARBHA_DIVISIONS = [
    {
        code: 'DIV-NGP',
        name: 'Nagpur',
        marathiName: 'नागपूर विभाग',
        districts: ['NGP', 'WRD', 'BHD', 'GND', 'CDP', 'GDC']
    },
    {
        code: 'DIV-AMT',
        name: 'Amravati',
        marathiName: 'अमरावती विभाग',
        districts: ['AMT', 'AKL', 'BLD', 'WSM', 'YVT']
    }
];

const DISTRICT_META = [
    {
        code: 'NGP',
        name: 'Nagpur',
        marathiName: 'नागपूर',
        division: 'Nagpur',
        center: [21.1498, 79.0806],
        talukas: [
            { name: 'Nagpur Urban', marathiName: 'नागपूर शहर', lat: 21.1458, lng: 79.0882, aliases: ['Nagpur City', 'Sitabuldi', 'Zero Mile'] },
            { name: 'Nagpur Rural', marathiName: 'नागपूर ग्रामीण', lat: 21.1700, lng: 79.0200 },
            { name: 'Hingna', marathiName: 'हिंगणा', lat: 21.1070, lng: 79.0020, aliases: ['MIDC Hingna'] },
            { name: 'Kamptee', marathiName: 'कामठी', lat: 21.2250, lng: 79.1990 },
            { name: 'Katol', marathiName: 'काटोल', lat: 21.2725, lng: 78.5872 },
            { name: 'Kalameshwar', marathiName: 'कळमेश्वर', lat: 21.2314, lng: 78.9182, aliases: ['Kalmeshwar'] },
            { name: 'Savner', marathiName: 'सावनेर', lat: 21.3910, lng: 78.9180, aliases: ['Saoner'] },
            { name: 'Narkhed', marathiName: 'नरखेड', lat: 21.4647, lng: 78.5342 },
            { name: 'Ramtek', marathiName: 'रामटेक', lat: 21.3950, lng: 79.3270 },
            { name: 'Parseoni', marathiName: 'पारशिवनी', lat: 21.3765, lng: 79.1560, aliases: ['Parshivni'] },
            { name: 'Mouda', marathiName: 'मौदा', lat: 21.1710, lng: 79.4015, aliases: ['Mauda'] },
            { name: 'Kuhi', marathiName: 'कुही', lat: 21.0238, lng: 79.3652 },
            { name: 'Umred', marathiName: 'उमरेड', lat: 20.8535, lng: 79.3248 },
            { name: 'Bhiwapur', marathiName: 'भिवापूर', lat: 20.7660, lng: 79.5205 }
        ]
    },
    {
        code: 'WRD',
        name: 'Wardha',
        marathiName: 'वर्धा',
        division: 'Nagpur',
        center: [20.7453, 78.6022],
        talukas: [
            { name: 'Wardha', marathiName: 'वर्धा', lat: 20.7453, lng: 78.6022, aliases: ['Sevagram'] },
            { name: 'Hinganghat', marathiName: 'हिंगणघाट', lat: 20.5508, lng: 78.8414 },
            { name: 'Arvi', marathiName: 'आर्वी', lat: 20.9866, lng: 78.2279 },
            { name: 'Deoli', marathiName: 'देवळी', lat: 20.6531, lng: 78.4810 },
            { name: 'Seloo', marathiName: 'सेलू', lat: 20.8403, lng: 78.7042, aliases: ['Selu'] },
            { name: 'Samudrapur', marathiName: 'समुद्रपूर', lat: 20.6425, lng: 78.9585 },
            { name: 'Ashti', marathiName: 'आष्टी', lat: 21.1965, lng: 78.1865 },
            { name: 'Karanja', marathiName: 'कारंजा', lat: 21.1636, lng: 78.4148, aliases: ['Karanja Ghadge'] }
        ]
    },
    {
        code: 'BHD',
        name: 'Bhandara',
        marathiName: 'भंडारा',
        division: 'Nagpur',
        center: [21.1702, 79.6489],
        talukas: [
            { name: 'Bhandara', marathiName: 'भंडारा', lat: 21.1702, lng: 79.6489 },
            { name: 'Tumsar', marathiName: 'तुमसर', lat: 21.3853, lng: 79.7347 },
            { name: 'Sakoli', marathiName: 'साकोली', lat: 21.0870, lng: 79.9922 },
            { name: 'Pauni', marathiName: 'पवनी', lat: 20.7932, lng: 79.6339, aliases: ['Pavani'] },
            { name: 'Mohadi', marathiName: 'मोहाडी', lat: 21.3251, lng: 79.6695 },
            { name: 'Lakhani', marathiName: 'लाखनी', lat: 21.0575, lng: 79.8260 },
            { name: 'Lakhandur', marathiName: 'लाखांदूर', lat: 20.7503, lng: 79.8732 }
        ]
    },
    {
        code: 'GND',
        name: 'Gondia',
        marathiName: 'गोंदिया',
        division: 'Nagpur',
        center: [21.4598, 80.1950],
        talukas: [
            { name: 'Gondia', marathiName: 'गोंदिया', lat: 21.4598, lng: 80.1950, aliases: ['Gondiya'] },
            { name: 'Tirora', marathiName: 'तिरोडा', lat: 21.4108, lng: 79.9367, aliases: ['Tiroda'] },
            { name: 'Amgaon', marathiName: 'आमगाव', lat: 21.3752, lng: 80.3820 },
            { name: 'Goregaon', marathiName: 'गोरेगाव', lat: 21.3210, lng: 80.1815 },
            { name: 'Deori', marathiName: 'देवरी', lat: 21.0695, lng: 80.3695 },
            { name: 'Arjuni Morgaon', marathiName: 'अर्जुनी मोरगाव', lat: 20.9228, lng: 80.0755, aliases: ['Morgaon Arjuni'] },
            { name: 'Sadak Arjuni', marathiName: 'सडक अर्जुनी', lat: 21.1165, lng: 80.1810 },
            { name: 'Salekasa', marathiName: 'सालेकसा', lat: 21.3125, lng: 80.4910 }
        ]
    },
    {
        code: 'CDP',
        name: 'Chandrapur',
        marathiName: 'चंद्रपूर',
        division: 'Nagpur',
        center: [19.9615, 79.2961],
        talukas: [
            { name: 'Chandrapur', marathiName: 'चंद्रपूर', lat: 19.9615, lng: 79.2961, aliases: ['Chanda'] },
            { name: 'Ballarpur', marathiName: 'बल्लारपूर', lat: 19.8390, lng: 79.3540, aliases: ['Ballarshah'] },
            { name: 'Warora', marathiName: 'वरोरा', lat: 20.2312, lng: 79.0020 },
            { name: 'Bhadravati', marathiName: 'भद्रावती', lat: 20.1066, lng: 79.1188 },
            { name: 'Brahmapuri', marathiName: 'ब्रह्मपुरी', lat: 20.6147, lng: 79.8555, aliases: ['Bramhapuri'] },
            { name: 'Chimur', marathiName: 'चिमूर', lat: 20.4912, lng: 79.3665 },
            { name: 'Mul', marathiName: 'मूल', lat: 20.0714, lng: 79.6730 },
            { name: 'Rajura', marathiName: 'राजुरा', lat: 19.7795, lng: 79.3690 },
            { name: 'Nagbhid', marathiName: 'नागभीड', lat: 20.5750, lng: 79.6602 },
            { name: 'Gondpipri', marathiName: 'गोंडपिपरी', lat: 19.7195, lng: 79.6962 },
            { name: 'Sindewahi', marathiName: 'सिंदेवाही', lat: 20.2852, lng: 79.6625 },
            { name: 'Saoli', marathiName: 'सावली', lat: 20.0870, lng: 79.7790, aliases: ['Savli'] },
            { name: 'Korpana', marathiName: 'कोरपना', lat: 19.8255, lng: 79.1205 },
            { name: 'Pombhurna', marathiName: 'पोंभुर्णा', lat: 19.8745, lng: 79.6155 },
            { name: 'Jivati', marathiName: 'जिवती', lat: 19.6540, lng: 79.1425 }
        ]
    },
    {
        code: 'GDC',
        name: 'Gadchiroli',
        marathiName: 'गडचिरोली',
        division: 'Nagpur',
        center: [20.1861, 80.0053],
        talukas: [
            { name: 'Gadchiroli', marathiName: 'गडचिरोली', lat: 20.1861, lng: 80.0053 },
            { name: 'Desaiganj (Wadsa)', marathiName: 'देसाईगंज (वडसा)', lat: 20.6256, lng: 79.9612, aliases: ['Desaiganj', 'Wadsa'] },
            { name: 'Armori', marathiName: 'आरमोरी', lat: 20.4675, lng: 79.9835 },
            { name: 'Chamorshi', marathiName: 'चामोर्शी', lat: 19.9188, lng: 79.8910 },
            { name: 'Aheri', marathiName: 'अहेरी', lat: 19.4136, lng: 80.0067 },
            { name: 'Dhanora', marathiName: 'धानोरा', lat: 20.2640, lng: 80.2980 },
            { name: 'Etapalli', marathiName: 'एटापल्ली', lat: 19.6352, lng: 80.2420 },
            { name: 'Bhamragad', marathiName: 'भामरागड', lat: 19.4235, lng: 80.6060 },
            { name: 'Kurkheda', marathiName: 'कुरखेडा', lat: 20.6075, lng: 80.1945 },
            { name: 'Korchi', marathiName: 'कोरची', lat: 20.6805, lng: 80.4220 },
            { name: 'Mulchera', marathiName: 'मुलचेरा', lat: 19.6710, lng: 79.9740 },
            { name: 'Sironcha', marathiName: 'सिरोंचा', lat: 18.8475, lng: 79.9610 }
        ]
    },
    {
        code: 'AMT',
        name: 'Amravati',
        marathiName: 'अमरावती',
        division: 'Amravati',
        center: [20.9320, 77.7523],
        talukas: [
            { name: 'Amravati', marathiName: 'अमरावती', lat: 20.9320, lng: 77.7523, aliases: ['Rajkamal Chowk'] },
            { name: 'Achalpur', marathiName: 'अचलपूर', lat: 21.2572, lng: 77.5085, aliases: ['Paratwada'] },
            { name: 'Anjangaon Surji', marathiName: 'अंजनगाव सुर्जी', lat: 21.1631, lng: 77.3106, aliases: ['Anjangaon'] },
            { name: 'Bhatkuli', marathiName: 'भातकुली', lat: 20.9035, lng: 77.6195 },
            { name: 'Chandur Railway', marathiName: 'चांदूर रेल्वे', lat: 20.8165, lng: 77.9810, aliases: ['Chandur'] },
            { name: 'Chandurbazar', marathiName: 'चांदूर बाजार', lat: 21.2422, lng: 77.7438, aliases: ['Chandur Bazar'] },
            { name: 'Chikhaldara', marathiName: 'चिखलदरा', lat: 21.4041, lng: 77.3264, aliases: ['Melghat'] },
            { name: 'Daryapur', marathiName: 'दर्यापूर', lat: 20.9255, lng: 77.3270 },
            { name: 'Dharni', marathiName: 'धारणी', lat: 21.5818, lng: 76.8745 },
            { name: 'Dhamangaon Railway', marathiName: 'धामणगाव रेल्वे', lat: 20.7858, lng: 78.1335, aliases: ['Dhamangaon'] },
            { name: 'Morshi', marathiName: 'मोर्शी', lat: 21.3272, lng: 78.0128 },
            { name: 'Nandgaon Khandeshwar', marathiName: 'नांदगाव खंडेश्वर', lat: 20.7270, lng: 77.8755 },
            { name: 'Tivsa', marathiName: 'तिवसा', lat: 21.0595, lng: 78.0570, aliases: ['Teosa'] },
            { name: 'Varud', marathiName: 'वरुड', lat: 21.4712, lng: 78.2670, aliases: ['Warud'] }
        ]
    },
    {
        code: 'AKL',
        name: 'Akola',
        marathiName: 'अकोला',
        division: 'Amravati',
        center: [20.7002, 77.0082],
        talukas: [
            { name: 'Akola', marathiName: 'अकोला', lat: 20.7002, lng: 77.0082 },
            { name: 'Akot', marathiName: 'अकोट', lat: 21.0955, lng: 77.0588 },
            { name: 'Balapur', marathiName: 'बाळापूर', lat: 20.6685, lng: 76.7795 },
            { name: 'Barshitakli', marathiName: 'बार्शीटाकळी', lat: 20.5790, lng: 77.0640 },
            { name: 'Murtizapur', marathiName: 'मूर्तिजापूर', lat: 20.7332, lng: 77.3595, aliases: ['Murtajapur'] },
            { name: 'Patur', marathiName: 'पातूर', lat: 20.4530, lng: 76.9355 },
            { name: 'Telhara', marathiName: 'तेल्हारा', lat: 21.0285, lng: 76.8425 }
        ]
    },
    {
        code: 'BLD',
        name: 'Buldhana',
        marathiName: 'बुलढाणा',
        division: 'Amravati',
        center: [20.5292, 76.1842],
        talukas: [
            { name: 'Buldhana', marathiName: 'बुलढाणा', lat: 20.5292, lng: 76.1842, aliases: ['Buldana'] },
            { name: 'Chikhli', marathiName: 'चिखली', lat: 20.3490, lng: 76.2565 },
            { name: 'Deulgaon Raja', marathiName: 'देऊळगाव राजा', lat: 20.0170, lng: 76.0405 },
            { name: 'Jalgaon Jamod', marathiName: 'जळगाव जामोद', lat: 21.0485, lng: 76.5345 },
            { name: 'Khamgaon', marathiName: 'खामगाव', lat: 20.7095, lng: 76.5655 },
            { name: 'Lonar', marathiName: 'लोणार', lat: 19.9855, lng: 76.5262, aliases: ['Lonar Lake'] },
            { name: 'Malkapur', marathiName: 'मलकापूर', lat: 20.8860, lng: 76.2015 },
            { name: 'Mehkar', marathiName: 'मेहकर', lat: 20.1558, lng: 76.5695 },
            { name: 'Motala', marathiName: 'मोताळा', lat: 20.6730, lng: 76.1975 },
            { name: 'Nandura', marathiName: 'नांदुरा', lat: 20.8345, lng: 76.4535 },
            { name: 'Sangrampur', marathiName: 'संग्रामपूर', lat: 21.0310, lng: 76.6875 },
            { name: 'Shegaon', marathiName: 'शेगाव', lat: 20.7932, lng: 76.6975, aliases: ['Gajanan Maharaj Temple Shegaon'] },
            { name: 'Sindkhed Raja', marathiName: 'सिंदखेड राजा', lat: 19.9565, lng: 76.1430 }
        ]
    },
    {
        code: 'WSM',
        name: 'Washim',
        marathiName: 'वाशिम',
        division: 'Amravati',
        center: [20.1113, 77.1330],
        talukas: [
            { name: 'Washim', marathiName: 'वाशिम', lat: 20.1113, lng: 77.1330 },
            { name: 'Karanja (Lad)', marathiName: 'कारंजा (लाड)', lat: 20.4832, lng: 77.4888, aliases: ['Karanja Lad'] },
            { name: 'Malegaon', marathiName: 'मालेगाव', lat: 20.2365, lng: 77.0195 },
            { name: 'Mangrulpir', marathiName: 'मंगरुळपीर', lat: 20.3175, lng: 77.3490 },
            { name: 'Manora', marathiName: 'मानोरा', lat: 20.2145, lng: 77.5475 },
            { name: 'Risod', marathiName: 'रिसोड', lat: 19.9742, lng: 76.7875 }
        ]
    },
    {
        code: 'YVT',
        name: 'Yavatmal',
        marathiName: 'यवतमाळ',
        division: 'Amravati',
        center: [20.3888, 78.1204],
        talukas: [
            { name: 'Yavatmal', marathiName: 'यवतमाळ', lat: 20.3888, lng: 78.1204 },
            { name: 'Arni', marathiName: 'आर्णी', lat: 20.0680, lng: 77.9435 },
            { name: 'Babhulgaon', marathiName: 'बाभूळगाव', lat: 20.5565, lng: 78.0955 },
            { name: 'Darwha', marathiName: 'दारव्हा', lat: 20.3110, lng: 77.7675 },
            { name: 'Digras', marathiName: 'दिग्रस', lat: 20.1055, lng: 77.7215 },
            { name: 'Ghatanji', marathiName: 'घाटंजी', lat: 20.1355, lng: 78.3165 },
            { name: 'Kalamb', marathiName: 'कळंब', lat: 20.4495, lng: 78.3270 },
            { name: 'Kelapur (Pandharkawada)', marathiName: 'केळापूर (पांढरकवडा)', lat: 20.0095, lng: 78.5540, aliases: ['Pandharkawada', 'Kelapur'] },
            { name: 'Mahagaon', marathiName: 'महागाव', lat: 19.8695, lng: 77.7420 },
            { name: 'Maregaon', marathiName: 'मारेगाव', lat: 19.9850, lng: 78.7950 },
            { name: 'Ner', marathiName: 'नेर', lat: 20.4835, lng: 77.8485 },
            { name: 'Pusad', marathiName: 'पुसद', lat: 19.9104, lng: 77.5688 },
            { name: 'Ralegaon', marathiName: 'राळेगाव', lat: 20.4220, lng: 78.5320 },
            { name: 'Umarkhed', marathiName: 'उमरखेड', lat: 19.5990, lng: 77.6975 },
            { name: 'Wani', marathiName: 'वणी', lat: 20.0566, lng: 78.9538, aliases: ['Vani'] },
            { name: 'Zari Jamani', marathiName: 'झरी जामणी', lat: 19.9085, lng: 78.7710 }
        ]
    }
];

export const VIDARBHA_LANDMARKS = [
    { name: 'Sitabuldi', marathiName: 'सीताबर्डी', category: 'Commercial Hub', locality: 'Sitabuldi', taluka: 'Nagpur Urban', district: 'Nagpur', lat: 21.1445, lng: 79.0825, aliases: ['Buldi', 'Variety Square'] },
    { name: 'Zero Mile Freedom Park', marathiName: 'झिरो माईल', category: 'Landmark', locality: 'Civil Lines', taluka: 'Nagpur Urban', district: 'Nagpur', lat: 21.1496, lng: 79.0806, aliases: ['Zero Mile'] },
    { name: 'Nagpur Railway Station', marathiName: 'नागपूर रेल्वे स्थानक', category: 'Railway Station', locality: 'Sitabuldi', taluka: 'Nagpur Urban', district: 'Nagpur', lat: 21.1518, lng: 79.0890, aliases: ['Nagpur Junction'] },
    { name: 'Dr. Babasaheb Ambedkar International Airport', marathiName: 'नागपूर विमानतळ', category: 'Airport', locality: 'Sonegaon', taluka: 'Nagpur Urban', district: 'Nagpur', lat: 21.0922, lng: 79.0472, aliases: ['Nagpur Airport'] },
    { name: 'Ambazari Lake', marathiName: 'अंबाझरी तलाव', category: 'Tourist Attraction', locality: 'Ambazari', taluka: 'Nagpur Urban', district: 'Nagpur', lat: 21.1292, lng: 79.0414 },
    { name: 'Futala Lake', marathiName: 'फुटाळा तलाव', category: 'Tourist Attraction', locality: 'Telangkhedi', taluka: 'Nagpur Urban', district: 'Nagpur', lat: 21.1538, lng: 79.0434 },
    { name: 'Deekshabhoomi', marathiName: 'दीक्षाभूमी', category: 'Landmark', locality: 'Laxmi Nagar', taluka: 'Nagpur Urban', district: 'Nagpur', lat: 21.1281, lng: 79.0669 },
    { name: 'AIIMS Nagpur', marathiName: 'एम्स नागपूर', category: 'Hospital', locality: 'MIHAN', taluka: 'Nagpur Rural', district: 'Nagpur', lat: 21.0365, lng: 79.0265 },
    { name: 'VNIT Nagpur', marathiName: 'व्हीएनआयटी नागपूर', category: 'University / College', locality: 'Ambazari', taluka: 'Nagpur Urban', district: 'Nagpur', lat: 21.1232, lng: 79.0515 },
    { name: 'Dharampeth', marathiName: 'धरमपेठ', category: 'Locality', locality: 'Dharampeth', taluka: 'Nagpur Urban', district: 'Nagpur', lat: 21.1415, lng: 79.0608 },
    { name: 'Sadar', marathiName: 'सदर', category: 'Market', locality: 'Sadar', taluka: 'Nagpur Urban', district: 'Nagpur', lat: 21.1590, lng: 79.0775 },
    { name: 'Civil Lines', marathiName: 'सिव्हिल लाईन्स', category: 'Government Office Area', locality: 'Civil Lines', taluka: 'Nagpur Urban', district: 'Nagpur', lat: 21.1558, lng: 79.0672 },
    { name: 'Ganeshpeth Central Bus Stand', marathiName: 'गणेशपेठ बस स्थानक', category: 'Bus Station', locality: 'Ganeshpeth', taluka: 'Nagpur Urban', district: 'Nagpur', lat: 21.1445, lng: 79.0938 },
    { name: 'Sevagram Ashram', marathiName: 'सेवाग्राम आश्रम', category: 'Tourist Attraction', locality: 'Sevagram', taluka: 'Wardha', district: 'Wardha', lat: 20.7279, lng: 78.6606, aliases: ['Sevagram'] },
    { name: 'Rajkamal Chowk', marathiName: 'राजकमल चौक', category: 'Commercial Hub', locality: 'Rajkamal Chowk', taluka: 'Amravati', district: 'Amravati', lat: 20.9317, lng: 77.7568, aliases: ['Rajkamal Square'] },
    { name: 'Amravati Railway Station', marathiName: 'अमरावती रेल्वे स्थानक', category: 'Railway Station', locality: 'Station Road', taluka: 'Amravati', district: 'Amravati', lat: 20.9355, lng: 77.7595 },
    { name: 'Sant Gadge Baba Amravati University', marathiName: 'संत गाडगे बाबा अमरावती विद्यापीठ', category: 'University / College', locality: 'Camp Area', taluka: 'Amravati', district: 'Amravati', lat: 20.9412, lng: 77.7885, aliases: ['SGBAU'] },
    { name: 'Ambadevi Temple', marathiName: 'अंबादेवी मंदिर', category: 'Temple', locality: 'Gandhi Chowk', taluka: 'Amravati', district: 'Amravati', lat: 20.9301, lng: 77.7541 },
    { name: 'Badnera Junction', marathiName: 'बडनेरा जंक्शन', category: 'Railway Station', locality: 'Badnera', taluka: 'Amravati', district: 'Amravati', lat: 20.8615, lng: 77.7288 },
    { name: 'Chikhaldara Hill Station', marathiName: 'चिखलदरा', category: 'Tourist Attraction', locality: 'Chikhaldara', taluka: 'Chikhaldara', district: 'Amravati', lat: 21.4041, lng: 77.3264 },
    { name: 'Akola Junction', marathiName: 'अकोला जंक्शन', category: 'Railway Station', locality: 'Station Road', taluka: 'Akola', district: 'Akola', lat: 20.7138, lng: 77.0079 },
    { name: 'Ratanlal Plot', marathiName: 'रतनलाल प्लॉट', category: 'Commercial Hub', locality: 'Ratanlal Plot', taluka: 'Akola', district: 'Akola', lat: 20.7031, lng: 77.0156 },
    { name: 'Shri Gajanan Maharaj Temple', marathiName: 'श्री गजानन महाराज मंदिर शेगाव', category: 'Temple', locality: 'Shegaon', taluka: 'Shegaon', district: 'Buldhana', lat: 20.7932, lng: 76.6975, aliases: ['Shegaon Temple'] },
    { name: 'Lonar Crater Lake', marathiName: 'लोणार सरोवर', category: 'Tourist Attraction', locality: 'Lonar', taluka: 'Lonar', district: 'Buldhana', lat: 19.9758, lng: 76.5069, aliases: ['Lonar Lake'] },
    { name: 'Tadoba Andhari Tiger Reserve Gate', marathiName: 'ताडोबा अंधारी व्याघ्र प्रकल्प', category: 'Tourist Attraction', locality: 'Moharli', taluka: 'Bhadravati', district: 'Chandrapur', lat: 20.1680, lng: 79.3180, aliases: ['Tadoba', 'Moharli Gate'] },
    { name: 'Chandrapur Railway Station', marathiName: 'चंद्रपूर रेल्वे स्थानक', category: 'Railway Station', locality: 'Station Road', taluka: 'Chandrapur', district: 'Chandrapur', lat: 19.9565, lng: 79.3025 },
    { name: 'Gondia Junction', marathiName: 'गोंदिया जंक्शन', category: 'Railway Station', locality: 'Civil Lines', taluka: 'Gondia', district: 'Gondia', lat: 21.4608, lng: 80.1945 },
    { name: 'Navegaon Bandh', marathiName: 'नवेगाव बांध', category: 'Tourist Attraction', locality: 'Navegaon', taluka: 'Arjuni Morgaon', district: 'Gondia', lat: 20.9225, lng: 80.1325 },
    { name: 'Yavatmal Bus Stand', marathiName: 'यवतमाळ बस स्थानक', category: 'Bus Station', locality: 'Civil Lines', taluka: 'Yavatmal', district: 'Yavatmal', lat: 20.3910, lng: 78.1225 },
    { name: 'Washim Railway Station', marathiName: 'वाशिम रेल्वे स्थानक', category: 'Railway Station', locality: 'Washim', taluka: 'Washim', district: 'Washim', lat: 20.1060, lng: 77.1290 },
    { name: 'Gadchiroli Bus Stand', marathiName: 'गडचिरोली बस स्थानक', category: 'Bus Station', locality: 'Gadchiroli', taluka: 'Gadchiroli', district: 'Gadchiroli', lat: 20.1845, lng: 80.0040 },
    { name: 'Bhandara Road Railway Station', marathiName: 'भंडारा रोड रेल्वे स्थानक', category: 'Railway Station', locality: 'Warthi', taluka: 'Bhandara', district: 'Bhandara', lat: 21.2190, lng: 79.6440 }
];

export function getDatasetMeta() {
    const ds = loadBoundaries();
    return {
        source: ds.source,
        attribution: ds.attribution,
        datasetVersion: ds.datasetVersion
    };
}

export function getDistricts() {
    const ds = loadBoundaries();
    return DISTRICT_META.map(d => {
        const b = ds.districts?.[d.code];
        return {
            ...d,
            centroid: b?.centroid || { type: 'Point', coordinates: [d.center[1], d.center[0]] },
            bbox: b?.bbox || null,
            boundary: b?.boundary || null,
            osmId: b?.osmId || null
        };
    });
}

export function resolveDistrict(value) {
    if (!value) return null;
    const norm = String(value).trim().toLowerCase();
    return getDistricts().find(d =>
        d.code.toLowerCase() === norm ||
        d.name.toLowerCase() === norm ||
        d.marathiName === String(value).trim()
    ) || null;
}

function pointInRing(pt, ring) {
    let inside = false;
    const [x, y] = pt;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-15) + xi);
        if (intersect) inside = !inside;
    }
    return inside;
}

function pointInPolygonCoords(pt, rings) {
    if (!Array.isArray(rings) || !rings.length) return false;
    if (!pointInRing(pt, rings[0])) return false;
    for (let i = 1; i < rings.length; i++) {
        if (pointInRing(pt, rings[i])) return false;
    }
    return true;
}

export function pointInGeoJSON(pt, geojson) {
    if (!geojson || !Array.isArray(pt) || pt.length !== 2) return false;
    if (geojson.type === 'Polygon') return pointInPolygonCoords(pt, geojson.coordinates);
    if (geojson.type === 'MultiPolygon') return geojson.coordinates.some(poly => pointInPolygonCoords(pt, poly));
    return false;
}

export function getVidarbhaMultiPolygon() {
    const districts = getDistricts();
    const coordinates = [];
    for (const d of districts) {
        if (d.boundary?.type === 'MultiPolygon') {
            coordinates.push(...d.boundary.coordinates);
        } else if (d.boundary?.type === 'Polygon') {
            coordinates.push(d.boundary.coordinates);
        }
    }
    return coordinates.length ? { type: 'MultiPolygon', coordinates } : null;
}

export function getDivisionMultiPolygon(divisionName) {
    const norm = String(divisionName || '').trim().toLowerCase();
    const districts = getDistricts().filter(d => d.division.toLowerCase() === norm);
    const coordinates = [];
    for (const d of districts) {
        if (d.boundary?.type === 'MultiPolygon') coordinates.push(...d.boundary.coordinates);
    }
    return coordinates.length ? { type: 'MultiPolygon', coordinates } : null;
}

export function findDistrictForPoint(lat, lng) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const pt = [lng, lat];
    const districts = getDistricts();
    for (const d of districts) {
        if (d.bbox && (lng < d.bbox[0] || lat < d.bbox[1] || lng > d.bbox[2] || lat > d.bbox[3])) continue;
        if (d.boundary && pointInGeoJSON(pt, d.boundary)) return d;
    }
    return null;
}

export function isInsideVidarbha(lat, lng) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    const districts = getDistricts();
    if (districts.some(d => d.boundary)) {
        return Boolean(findDistrictForPoint(lat, lng));
    }
    // Fallback sanity check only if boundary dataset file could not be loaded
    return lat >= 18.7 && lat <= 21.8 && lng >= 75.8 && lng <= 81.1;
}

export function getVidarbhaBBox() {
    const districts = getDistricts();
    const boxes = districts.map(d => d.bbox).filter(Boolean);
    if (!boxes.length) return [75.9, 18.7, 81.0, 21.8];
    return [
        Math.min(...boxes.map(b => b[0])),
        Math.min(...boxes.map(b => b[1])),
        Math.max(...boxes.map(b => b[2])),
        Math.max(...boxes.map(b => b[3]))
    ];
}

export function getTalukasForDistrict(districtValue) {
    const d = resolveDistrict(districtValue);
    if (!d) return [];
    return d.talukas.map(t => ({
        ...t,
        district: d.name,
        districtCode: d.code,
        division: d.division
    }));
}

export function getAllTalukas() {
    return getDistricts().flatMap(d => d.talukas.map(t => ({
        ...t,
        district: d.name,
        districtCode: d.code,
        division: d.division
    })));
}
