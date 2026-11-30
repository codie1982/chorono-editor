const { randomInt } = require('node:crypto')

// Local catalog. Sources include the Academy’s animation and acting archives
// and the Computer History Museum’s Hall of Fellows.
const projectNameCatalog = {
  animators: [
    'Hayao Miyazaki', 'Isao Takahata', 'Satoshi Kon', 'Mamoru Hosoda', 'Makoto Shinkai',
    'Naoko Yamada', 'Osamu Tezuka', 'Yuri Norstein', 'Aleksandr Petrov', 'Nina Shorina',
    'Lotte Reiniger', 'Jiří Trnka', 'Jan Švankmajer', 'Karel Zeman', 'Břetislav Pojar',
    'Michel Ocelot', 'Sylvain Chomet', 'René Laloux', 'Marjane Satrapi', 'Tomm Moore',
    'Nick Park', 'Peter Lord', 'Caroline Leaf', 'Norman McLaren', 'Frédéric Back',
    'Walt Disney', 'Ub Iwerks', 'Chuck Jones', 'Tex Avery', 'Friz Freleng',
    'Richard Williams', 'Glen Keane', 'John Hubley', 'Faith Hubley', 'Mary Blair',
    'Rebecca Sugar', 'Nora Twomey', 'Anca Damian', 'Signe Baumane', 'Art Babbitt',
  ],
  actors: [
    'Meryl Streep', 'Denzel Washington', 'Cate Blanchett', 'Daniel Day-Lewis', 'Ingrid Bergman',
    'Katharine Hepburn', 'Audrey Hepburn', 'Bette Davis', 'Sidney Poitier', 'Toshiro Mifune',
    'Setsuko Hara', 'Machiko Kyō', 'Gong Li', 'Maggie Cheung', 'Tony Leung',
    'Michelle Yeoh', 'Jackie Chan', 'Shah Rukh Khan', 'Amitabh Bachchan', 'Irrfan Khan',
    'Sridevi', 'Shabana Azmi', 'Omar Sharif', 'Faten Hamama', 'Hiam Abbass',
    'Şener Şen', 'Türkan Şoray', 'Kadir İnanır', 'Juliette Binoche', 'Isabelle Huppert',
    'Sophia Loren', 'Marcello Mastroianni', 'Penélope Cruz', 'Javier Bardem', 'Carmen Maura',
    'Fernanda Montenegro', 'Ricardo Darín', 'Sônia Braga', 'Viola Davis', 'Anthony Hopkins',
  ],
  programmers: [
    'Ada Lovelace', 'Grace Hopper', 'Margaret Hamilton', 'Barbara Liskov', 'Frances Allen',
    'Jean Bartik', 'Betty Holberton', 'Mary Jackson', 'Radia Perlman', 'Adele Goldberg',
    'Sophie Wilson', 'Karen Spärck Jones', 'Evelyn Boyd Granville', 'Katherine Johnson', 'Annie Easley',
    'Alan Turing', 'Donald Knuth', 'Edsger Dijkstra', 'Niklaus Wirth', 'John Backus',
    'Dennis Ritchie', 'Ken Thompson', 'Brian Kernighan', 'Linus Torvalds', 'Guido van Rossum',
    'James Gosling', 'Bjarne Stroustrup', 'Tim Berners-Lee', 'Brendan Eich', 'Yukihiro Matsumoto',
    'Yoshua Bengio', 'John Carmack', 'Rob Pike', 'Alan Kay', 'Seymour Papert',
    'Håkon Wium Lie', 'Rasmus Lerdorf', 'Anders Hejlsberg', 'John McCarthy', 'Steve Wozniak',
  ],
}

const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const categories = Object.values(projectNameCatalog)

/** Generate a local display name from two different fields and a suffix that
 * always contains both letters and digits. Folder creation handles collisions. */
function generateProjectName() {
  const first = randomInt(categories.length)
  const second = (first + 1 + randomInt(categories.length - 1)) % categories.length
  const surname = names => names[randomInt(names.length)].split(' ').at(-1)
  const code = letters[randomInt(letters.length)] + randomInt(10) + letters[randomInt(letters.length)] + randomInt(10)
  return surname(categories[first]) + ' ' + surname(categories[second]) + ' ' + code
}

module.exports = { generateProjectName, projectNameCatalog }
