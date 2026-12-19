import {setup,$,copy} from '../studio.js';
setup();
$('subject').onchange=()=>{
  $('inquiry').href=$('subject').selectedIndex===3?'https://forms.gle/TgX3yyRu2SZb5mZD6':'https://forms.gle/f9YKt6TedBUJZ3nw8';
};
$('contact-form').onsubmit=event=>{
  event.preventDefault();
  $('draft').value='Domus · '+$('subject').value+'\n\n'+$('message').value;
  copy($('draft'),$('feedback'));
};
