const fs = require('fs');
const path = require('path');

function walk(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  list.forEach(function(file) {
    file = dir + '/' + file;
    const stat = fs.statSync(file);
    if (stat && stat.isDirectory()) { 
      results = results.concat(walk(file));
    } else { 
      if (file.endsWith('.tsx') || file.endsWith('.ts')) {
        results.push(file);
      }
    }
  });
  return results;
}

const files = walk('d:/cibersistema/frontend/src');

files.forEach(file => {
  let content = fs.readFileSync(file, 'utf8');
  let original = content;

  // Enhance extreme rounding for large containers
  content = content.replace(/rounded-md/g, 'rounded-[2rem]');
  content = content.replace(/rounded-lg/g, 'rounded-[2.5rem]');
  content = content.replace(/rounded-sm/g, 'rounded-xl');
  content = content.replace(/rounded\s/g, 'rounded-2xl ');
  content = content.replace(/rounded"/g, 'rounded-2xl"');
  
  if (content !== original) {
    fs.writeFileSync(file, content, 'utf8');
    console.log('Rounded: ' + file);
  }
});
